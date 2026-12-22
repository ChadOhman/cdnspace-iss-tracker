/**
 * Keeps the last fetched orbit elements across a restart.
 *
 * The element archive (tle_history) records when a set was first seen, not
 * when the sources were last asked, so it cannot say whether a fetch is due.
 * This stores the last successful fetch, the set and its time, as one site
 * setting. At startup the poller reuses it when it is recent enough (see
 * startTle), and the next fetch is timed from it, so restarts neither add
 * requests to the sources nor shift the two-hour rhythm.
 */

import type { TleSnapshot } from "./tle-poller";

/** Name of the site setting that holds the snapshot. */
export const TLE_SNAPSHOT_SETTING = "tle_last_fetch";

export function encodeTleSnapshot(snapshot: TleSnapshot): string {
  return JSON.stringify({
    fetchedAt: snapshot.fetchedAt,
    line1: snapshot.tle.line1,
    line2: snapshot.tle.line2,
  });
}

/** Read a stored snapshot. Anything missing or malformed gives null. */
export function decodeTleSnapshot(raw: string | null | undefined): TleSnapshot | null {
  if (!raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null) return null;
  const { fetchedAt, line1, line2 } = parsed as Record<string, unknown>;
  if (typeof fetchedAt !== "number" || !Number.isFinite(fetchedAt)) return null;
  if (typeof line1 !== "string" || typeof line2 !== "string") return null;
  return { tle: { line1, line2 }, fetchedAt };
}

/**
 * How long to wait before the next fetch, so that fetches stay one interval
 * apart across a restart. With no known fetch time, wait a full interval, as
 * the poller always has after a failed first fetch.
 */
export function nextPollDelay(fetchedAt: number | null, nowMs: number, intervalMs: number): number {
  if (fetchedAt === null) return intervalMs;
  return Math.min(intervalMs, Math.max(0, fetchedAt + intervalMs - nowMs));
}

/**
 * Returns a function to call after every poll. It stores the snapshot when
 * its fetch time is new and resolves to whether it stored one. A failed save
 * is logged and tried again after the next poll.
 */
export function createTleSnapshotSaver(
  save: (value: string) => Promise<void>
): (snapshot: TleSnapshot | null) => Promise<boolean> {
  let lastSavedAt: number | null = null;

  return async function saveSnapshot(snapshot) {
    if (!snapshot || snapshot.fetchedAt === lastSavedAt) return false;
    try {
      await save(encodeTleSnapshot(snapshot));
      lastSavedAt = snapshot.fetchedAt;
      return true;
    } catch (err) {
      console.error("[tle] Failed to save the last fetch:", err instanceof Error ? err.message : err);
      return false;
    }
  };
}
