/**
 * Pure helpers for showing the archive "as of" a past moment (replay mode).
 */

import type { ISSEvent } from "@/lib/types";

/**
 * How an event stood at `atMs`, whatever its status is today.
 *
 * The events table holds today's status. In replay an event that has since
 * completed must read as in progress while the replay clock is inside it, and
 * as scheduled before it. The window is the recorded start and end where the
 * tracker recorded them, and the scheduled ones otherwise.
 */
export function eventAsOf(event: ISSEvent, atMs: number): ISSEvent {
  if (event.status === "cancelled") return event;
  const start = event.actualStart ?? event.scheduledStart;
  const end = event.actualEnd ?? event.scheduledEnd;
  if (atMs < start) return { ...event, status: "scheduled", actualStart: null, actualEnd: null };
  if (atMs < end) return { ...event, status: "active", actualStart: start, actualEnd: null };
  return { ...event, status: "completed" };
}

/** The archive stores a position every few seconds. A longer hole than this hides when a change happened. */
export const MAX_ARCHIVE_GAP_MS = 60_000;

/**
 * Seconds from `atMs` until the station next crossed between sunlight and
 * shadow, read from the archive: `changeAtMs` is the first archived row after
 * `atMs` with the other sunlight state, `previousAtMs` the row just before it.
 *
 * Null when there is no such row, or when the archive has a hole just before
 * it, because the change then happened at some unknown time inside the hole.
 */
export function secondsToSunlightChange(
  atMs: number,
  changeAtMs: number | null,
  previousAtMs: number | null
): number | null {
  if (changeAtMs === null || previousAtMs === null) return null;
  if (changeAtMs - previousAtMs > MAX_ARCHIVE_GAP_MS) return null;
  return Math.max(0, Math.round((changeAtMs - atMs) / 1000));
}

/** Further than the station travels in about eight minutes: not the next point of the same track. */
const JUMP_DEGREES = 30;

/**
 * True when two consecutive map positions are too far apart to be joined by a
 * line: a jump in replay, or the first position after a long gap.
 */
export function isPositionJump(from: [number, number], to: [number, number]): boolean {
  const rad = Math.PI / 180;
  const [lat1, lon1] = [from[0] * rad, from[1] * rad];
  const [lat2, lon2] = [to[0] * rad, to[1] * rad];
  const h =
    Math.sin((lat2 - lat1) / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin((lon2 - lon1) / 2) ** 2;
  const degrees = (2 * Math.asin(Math.min(1, Math.sqrt(h)))) / rad;
  return degrees > JUMP_DEGREES;
}

/**
 * What the Upcoming list is given. `undefined` when not replaying, so the
 * list reads today's feed. During replay it is the events archived as of the
 * replay time, and `null` when nothing is archived for that time.
 */
export function replayUpcomingEvents(
  replaying: boolean,
  snapshot: { upcomingEvents?: ISSEvent[] | null } | null | undefined
): ISSEvent[] | null | undefined {
  if (!replaying) return undefined;
  if (!snapshot) return null;
  return snapshot.upcomingEvents ?? [];
}
