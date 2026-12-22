/**
 * Remembers when the schedule source was last asked, across a restart.
 *
 * The events themselves are already in the database, so a restart loses
 * nothing by not asking again. This stores the time of the last request, made
 * or failed, as one site setting. At startup the poller skips its fetch while
 * that request is under one poll interval old and times the next one from it,
 * so a run of restarts is not a run of requests to the source (The Space Devs
 * answered those with 429 Too Many Requests).
 *
 * It is the time of the request, not of the last good answer: what the source
 * counts is how often it is asked.
 */

import { nextPollDelay } from "./tle-snapshot";

/** Name of the site setting that holds the time. */
export const SCHEDULE_ASKED_SETTING = "schedule_last_asked";

export function encodeAskedAt(askedAt: number): string {
  return String(askedAt);
}

/** Read a stored time. Anything missing or malformed gives null. */
export function decodeAskedAt(raw: string | null | undefined): number | null {
  if (!raw || !/^\d+$/.test(raw.trim())) return null;
  const askedAt = Number(raw);
  return Number.isSafeInteger(askedAt) && askedAt > 0 ? askedAt : null;
}

/**
 * How long to wait at startup before asking the source. With no known
 * request, ask at once. Otherwise wait out what is left of the interval, and
 * never longer than one interval, whatever the stored time says.
 */
export function scheduleStartDelay(askedAt: number | null, nowMs: number, intervalMs: number): number {
  return askedAt === null ? 0 : nextPollDelay(askedAt, nowMs, intervalMs);
}
