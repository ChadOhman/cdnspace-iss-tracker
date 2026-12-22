/**
 * Archiving of the orbit elements (TLE) the tracker propagates from.
 *
 * Positions are archived every few seconds, but a position cannot be turned
 * back into a pass prediction: that needs the elements that were in force.
 * Keeping each new set makes it possible to work out passes for a past time
 * (replay) from the elements of that time.
 */

import { checkTleEpoch, tleEpochToMs, type TleData } from "./tle-poller";

/** Stores one element set. Must do nothing if that exact set is already stored. */
export type SaveTle = (tle: TleData, fetchedAtMs: number, epochMs: number) => Promise<void>;

/**
 * Returns a function to call with the result of every poll. It stores an
 * element set the first time it is seen and resolves to whether it stored one.
 *
 * Only sets with a usable epoch are stored. When every source fails, the
 * poller falls back to the least bad set it knows of, and such a set (a
 * planned-trajectory segment dated in the future, say) must not be mistaken
 * later for the orbit the station was on.
 *
 * A failed save is logged and tried again at the next poll.
 */
export function createTleArchiver(
  save: SaveTle,
  now: () => number = Date.now
): (tle: TleData | null) => Promise<boolean> {
  let lastSaved: string | null = null;

  return async function archive(tle) {
    if (!tle) return false;
    const key = `${tle.line1}\n${tle.line2}`;
    if (key === lastSaved) return false;

    const nowMs = now();
    if (checkTleEpoch(tle, nowMs) !== null) return false;

    try {
      await save(tle, nowMs, tleEpochToMs(tle.line1));
      lastSaved = key;
      return true;
    } catch (err) {
      console.error("[tle] Failed to archive element set:", err instanceof Error ? err.message : err);
      return false;
    }
  };
}
