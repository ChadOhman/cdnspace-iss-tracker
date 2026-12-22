/**
 * The decision behind useBuildCheck, kept free of the DOM so it can be tested:
 * given what this page was built from and what /api/build just answered,
 * should the page reload?
 */

/** How often an open page asks the server which build it is running. */
export const BUILD_CHECK_INTERVAL_MS = 60_000;

/**
 * How many times one tab may reload for the same server build. A reload that
 * still leaves the page on an older build (a cached page, or a server that
 * reports a build its pages were not made from) would otherwise repeat every
 * minute for as long as the tab stays open.
 */
export const MAX_RELOADS_PER_BUILD = 3;

/** What both sides report when the git hash could not be read at build time. */
const UNKNOWN_BUILD = "unknown";

/** The reloads this tab has already made for one server build. */
export interface ReloadRecord {
  buildId: string;
  count: number;
}

export interface BuildCheckInput {
  /** Build id compiled into this page's JavaScript. */
  clientBuildId: string;
  /** Whether /api/build answered with a 2xx status. */
  ok: boolean;
  /** The parsed JSON body of that answer. */
  body: unknown;
  /** What this tab has already reloaded for, if anything. */
  previous: ReloadRecord | null;
}

/** The build id in an /api/build answer, or null when there is none to trust. */
export function serverBuildId(body: unknown): string | null {
  if (typeof body !== "object" || body === null) return null;
  const id = (body as { buildId?: unknown }).buildId;
  if (typeof id !== "string") return null;
  const trimmed = id.trim();
  if (!trimmed || trimmed === UNKNOWN_BUILD) return null;
  return trimmed;
}

/**
 * Decide whether to reload. Returns the record to store before reloading, or
 * null when the page should stay as it is.
 *
 * The page stays when it does not know its own build, when the server did not
 * give a usable answer (an error status, or a body without a build id, as
 * happens while the server restarts), when both sides agree, and when this tab
 * has already reloaded for that build as often as it is allowed to.
 */
export function nextBuildReload(input: BuildCheckInput): ReloadRecord | null {
  const { clientBuildId, ok, body, previous } = input;
  if (!clientBuildId) return null;
  if (!ok) return null;
  const serverId = serverBuildId(body);
  if (!serverId || serverId === clientBuildId) return null;
  const already = previous && previous.buildId === serverId ? previous.count : 0;
  if (already >= MAX_RELOADS_PER_BUILD) return null;
  return { buildId: serverId, count: already + 1 };
}

/** Read a stored reload record back; anything malformed counts as none. */
export function parseReloadRecord(raw: string | null): ReloadRecord | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<ReloadRecord> | null;
    if (
      parsed &&
      typeof parsed.buildId === "string" &&
      parsed.buildId !== "" &&
      typeof parsed.count === "number" &&
      Number.isInteger(parsed.count) &&
      parsed.count > 0
    ) {
      return { buildId: parsed.buildId, count: parsed.count };
    }
  } catch {
    /* malformed: treat as no record */
  }
  return null;
}
