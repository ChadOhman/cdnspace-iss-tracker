/**
 * TLE Poller
 *
 * Fetches the ISS Two-Line Element set and caches it in memory.
 * Tries CelesTrak first, then several mirrors of the NORAD catalogue set,
 * and rejects any element set whose epoch is in the future or too old.
 */

import { CELESTRAK_TLE_URL, TLE_POLL_INTERVAL_MS } from "@/lib/constants";

export interface TleData {
  line1: string;
  line2: string;
}

/** An element set together with when it was fetched from a source. */
export interface TleSnapshot {
  tle: TleData;
  fetchedAt: number;
}

/** How long to wait for the saved snapshot at startup before fetching instead. */
const SAVED_SNAPSHOT_WAIT_MS = 2000;

const USER_AGENT = "ISS-Tracker/1.0 (https://iss.cdnspace.ca; contact@cdnspace.ca)";

/**
 * TLE sources in priority order. All of these publish the NORAD catalogue
 * element set for the ISS; the first one that returns a usable set wins.
 */
const TLE_SOURCES = [
  CELESTRAK_TLE_URL,
  "https://db.satnogs.org/api/tle/?norad_cat_id=25544&format=json",
  "https://live.ariss.org/iss.txt",
  "https://api.wheretheiss.at/v1/satellites/25544/tles",
  "https://tle.ivanstanojevic.me/api/tle/25544",
];

const ISS_CATALOG_NUMBER = "25544";

/**
 * How far ahead of "now" an element set's epoch may be. Catalogue sets are
 * fitted to past tracking, so their epoch is always behind us. A set dated
 * days ahead is a *planned-trajectory* segment (CelesTrak SupGP, served by
 * some mirrors as "ISS [Segment N]"): it describes the orbit after burns that
 * have not happened yet, and propagating it back to today put the station
 * ~4,000 km from where it really was (Dec 2026).
 */
export const MAX_TLE_FUTURE_MS = 60 * 60 * 1000;

/** Element sets older than this are too stale to trust for a low orbit. */
export const MAX_TLE_AGE_MS = 14 * 24 * 60 * 60 * 1000;

export type TleProblem = "future-epoch" | "stale-epoch";

/**
 * Parse a TLE epoch (line 1, columns 19–32: "YYDDD.DDDDDDDD") to a UTC
 * millisecond timestamp. Two-digit years 57–99 map to 1957–1999 and 00–56 to
 * 2000–2056 (the conventional TLE pivot).
 */
export function tleEpochToMs(line1: string): number {
  const field = line1.substring(18, 32).trim();
  const yy = parseInt(field.substring(0, 2), 10);
  const year = yy < 57 ? 2000 + yy : 1900 + yy;
  const dayOfYear = parseFloat(field.substring(2)); // 1-based day with fraction
  return Date.UTC(year, 0, 1) + (dayOfYear - 1) * 86_400_000;
}

/**
 * Check that an element set's epoch is close enough to `nowMs` to propagate
 * from. Returns null when it is usable, otherwise why it is not.
 */
export function checkTleEpoch(tle: TleData, nowMs: number): TleProblem | null {
  const epochMs = tleEpochToMs(tle.line1);
  if (!Number.isFinite(epochMs)) return "stale-epoch";
  if (epochMs - nowMs > MAX_TLE_FUTURE_MS) return "future-epoch";
  if (nowMs - epochMs > MAX_TLE_AGE_MS) return "stale-epoch";
  return null;
}

/**
 * The cached element set lives on globalThis, not in module scope. Next
 * bundles this module separately for instrumentation.ts and for each API
 * route that imports it, so a module-level variable exists once per bundle.
 * With a module-level cache the background poller refreshed only its own
 * copy: /api/orbit and /api/passes each fetched a set on their first request
 * and then kept propagating from it until the next restart.
 */
interface TleState {
  /** The most recently accepted element set. */
  current: TleData | null;
  /** When `current` was fetched from a source; null if it is only a fallback. */
  fetchedAt: number | null;
  /** A poll that is still running, so concurrent callers share one fetch. */
  inFlight: Promise<TleData | null> | null;
}
const globalTle = globalThis as typeof globalThis & {
  __issTrackerTle?: TleState;
};
const tleState: TleState = (globalTle.__issTrackerTle ??= {
  current: null,
  fetchedAt: null,
  inFlight: null,
});
// A state object created by an older build (dev hot reload) lacks newer fields.
tleState.fetchedAt ??= null;

/** Returns the cached TLE without triggering a network request. */
export function getCurrentTle(): TleData | null {
  return tleState.current;
}

/**
 * The cached set with the time it was fetched, or null when there is no set
 * or the cached one did not come from a successful fetch.
 */
export function getTleSnapshot(): TleSnapshot | null {
  if (!tleState.current || tleState.fetchedAt === null) return null;
  return { tle: tleState.current, fetchedAt: tleState.fetchedAt };
}

/**
 * Can a snapshot saved before a restart stand in for a fresh fetch? Only if
 * it was fetched less than `maxAgeMs` ago, is a well-formed ISS set, and its
 * epoch is still usable.
 */
export function isReusableSnapshot(
  saved: TleSnapshot | null,
  nowMs: number,
  maxAgeMs: number = TLE_POLL_INTERVAL_MS
): saved is TleSnapshot {
  if (!saved) return false;
  const ageMs = nowMs - saved.fetchedAt;
  if (!(ageMs >= 0 && ageMs < maxAgeMs)) return false;
  if (!isValidTle(saved.tle?.line1, saved.tle?.line2)) return false;
  return checkTleEpoch(saved.tle, nowMs) === null;
}

/**
 * Get the first element set after the server starts.
 *
 * Every restart used to fetch from the sources again. A run of deploys
 * therefore became a run of requests minutes apart, and CelesTrak answered
 * those with 403 (Dec 2026). The sources publish a new set every few hours
 * at most, so a set fetched under one poll interval ago is as good as a new
 * fetch: `loadSaved` supplies the snapshot saved before the restart and it is
 * reused when isReusableSnapshot allows. Otherwise, or if loading it fails or
 * is slow, this fetches as pollTle does.
 *
 * It shares the in-flight slot with pollTle, so a request that arrives while
 * the server is starting waits for this and does not start a fetch of its own.
 */
export function startTle(
  loadSaved: () => Promise<TleSnapshot | null>,
  maxAgeMs: number = TLE_POLL_INTERVAL_MS
): Promise<TleData | null> {
  tleState.inFlight ??= restoreOrFetch(loadSaved, maxAgeMs).finally(() => {
    tleState.inFlight = null;
  });
  return tleState.inFlight;
}

async function restoreOrFetch(
  loadSaved: () => Promise<TleSnapshot | null>,
  maxAgeMs: number
): Promise<TleData | null> {
  if (tleState.current === null) {
    const saved = await loadWithin(loadSaved, SAVED_SNAPSHOT_WAIT_MS);
    const now = Date.now();
    if (isReusableSnapshot(saved, now, maxAgeMs)) {
      tleState.current = saved.tle;
      tleState.fetchedAt = saved.fetchedAt;
      const minutes = Math.round((now - saved.fetchedAt) / 60_000);
      console.log(`[tle] Reusing the TLE fetched ${minutes} min ago, no fetch needed`);
      return tleState.current;
    }
  }
  return fetchBestTle();
}

/** Resolve to what `load` gives, or to null if it fails or takes too long. */
async function loadWithin(
  load: () => Promise<TleSnapshot | null>,
  limitMs: number
): Promise<TleSnapshot | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tooSlow = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), limitMs);
  });
  try {
    return await Promise.race([load(), tooSlow]);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Fetch the latest ISS TLE, trying multiple sources.
 *
 * A source only wins if its element set has a usable epoch (see
 * checkTleEpoch). If every source fails or is unusable, we keep whichever
 * set we know of — cached or just rejected — whose epoch is closest to now,
 * so the tracker degrades to "slightly stale" rather than "confidently wrong".
 *
 * Callers that overlap (the boot poll and a request arriving on a cold
 * server, say) share one round of fetches instead of each starting their own.
 */
export function pollTle(): Promise<TleData | null> {
  tleState.inFlight ??= fetchBestTle().finally(() => {
    tleState.inFlight = null;
  });
  return tleState.inFlight;
}

async function fetchBestTle(): Promise<TleData | null> {
  const now = Date.now();
  const rejected: TleData[] = [];

  for (const url of TLE_SOURCES) {
    const host = new URL(url).hostname;
    const result = await tryFetchTle(url);
    if (!result) continue;

    const problem = checkTleEpoch(result, now);
    if (problem) {
      const epoch = new Date(tleEpochToMs(result.line1)).toISOString();
      console.warn(`[tle] ${host} returned an unusable element set (${problem}, epoch ${epoch}) — trying next source`);
      rejected.push(result);
      continue;
    }

    tleState.current = result;
    tleState.fetchedAt = Date.now();
    console.log(`[tle] Fetched TLE from ${host}`);
    return tleState.current;
  }

  const fallbacks = tleState.current ? [tleState.current, ...rejected] : rejected;
  if (fallbacks.length === 0) {
    console.error("[tle] All TLE sources failed, no cached TLE available");
    return null;
  }

  const distance = (t: TleData) => Math.abs(tleEpochToMs(t.line1) - now);
  const best = fallbacks.reduce((a, b) => (distance(b) < distance(a) ? b : a));
  if (best === tleState.current) {
    console.warn("[tle] No source returned a usable TLE, using cached TLE");
  } else {
    console.error(
      `[tle] No source returned a usable TLE — falling back to the closest epoch available (${new Date(tleEpochToMs(best.line1)).toISOString()}); position may be inaccurate`
    );
  }
  // A set that no source just confirmed keeps its old fetch time, or has none.
  if (best !== tleState.current) tleState.fetchedAt = null;
  tleState.current = best;
  return tleState.current;
}

/** Test hook: forget the cached TLE. */
export function resetTleCacheForTests(): void {
  tleState.current = null;
  tleState.fetchedAt = null;
  tleState.inFlight = null;
}

async function tryFetchTle(url: string): Promise<TleData | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10_000);

  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { "User-Agent": USER_AGENT },
    });

    if (!res.ok) {
      console.warn(`[tle] ${new URL(url).hostname} returned ${res.status}`);
      return null;
    }

    const contentType = res.headers.get("content-type") ?? "";
    const text = await res.text();

    // Handle JSON format (SatNOGS, wheretheiss.at, tle.ivanstanojevic.me)
    if (contentType.includes("json") || /^[{[]/.test(text.trimStart())) {
      try {
        const parsed = JSON.parse(text);
        const json = Array.isArray(parsed) ? parsed[0] : parsed;
        const line1 = json?.line1 ?? json?.tle_line1 ?? json?.tle1;
        const line2 = json?.line2 ?? json?.tle_line2 ?? json?.tle2;
        if (isValidTle(line1, line2)) {
          return { line1, line2 };
        }
      } catch {
        return null;
      }
      console.warn(`[tle] ${new URL(url).hostname} returned unparseable response`);
      return null;
    }

    // Handle text format (CelesTrak, ARISS)
    const lines = text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    let line1: string | undefined;
    let line2: string | undefined;

    if (lines.length >= 3) {
      line1 = lines[1];
      line2 = lines[2];
    } else if (lines.length >= 2) {
      line1 = lines[0];
      line2 = lines[1];
    }

    if (isValidTle(line1, line2)) {
      return { line1: line1!, line2: line2! };
    }

    console.warn(`[tle] ${new URL(url).hostname} returned unparseable response`);
    return null;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (!msg.includes("abort")) {
      console.warn(`[tle] ${new URL(url).hostname} failed: ${msg}`);
    }
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

function isValidTle(line1?: string, line2?: string): boolean {
  return !!(
    line1?.startsWith("1 ") &&
    line2?.startsWith("2 ") &&
    line1.length >= 69 &&
    line2.length >= 69 &&
    line1.substring(2, 7) === ISS_CATALOG_NUMBER &&
    line2.substring(2, 7) === ISS_CATALOG_NUMBER
  );
}
