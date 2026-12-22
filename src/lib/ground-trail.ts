/**
 * The station's recent path over the ground: the solid line behind it on the map.
 */

import { isPositionJump } from "@/lib/replay-view";

/** [latitude, longitude] in degrees. */
export type TrailPoint = [number, number];

/** About one orbit at one position a second. */
export const MAX_TRAIL_POINTS = 5400;

/**
 * Add the station's position to its trail, in place.
 *
 * A repeat of the last point adds nothing, so two callers can feed the same
 * trail. A position far from the last one is not the next point of the same
 * track (a jump in replay, or the first fix after a long gap): the trail
 * starts again there instead of drawing a line across the map.
 */
export function appendTrailPoint(trail: TrailPoint[], point: TrailPoint, max = MAX_TRAIL_POINTS): void {
  const last = trail[trail.length - 1];
  if (last && last[0] === point[0] && last[1] === point[1]) return;
  if (last && isPositionJump(last, point)) trail.length = 0;
  trail.push(point);
  while (trail.length > max) trail.shift();
}
