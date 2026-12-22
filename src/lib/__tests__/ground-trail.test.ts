/**
 * Tests for the station's ground trail.
 */

import { describe, it, expect } from "@jest/globals";
import { appendTrailPoint, MAX_TRAIL_POINTS, type TrailPoint } from "../ground-trail";

describe("appendTrailPoint", () => {
  it("adds each new position to the end", () => {
    const trail: TrailPoint[] = [];
    appendTrailPoint(trail, [10, 20]);
    appendTrailPoint(trail, [10.05, 20.07]);
    expect(trail).toEqual([
      [10, 20],
      [10.05, 20.07],
    ]);
  });

  it("ignores a repeat of the last position, so two feeders can share a trail", () => {
    const trail: TrailPoint[] = [];
    // The page and a map both report every position.
    for (const point of [[1, 1], [1.05, 1.07], [1.1, 1.14]] as TrailPoint[]) {
      appendTrailPoint(trail, point);
      appendTrailPoint(trail, point);
    }
    expect(trail).toHaveLength(3);
  });

  it("starts again after a jump instead of drawing a line across the map", () => {
    const trail: TrailPoint[] = [
      [10, 20],
      [10.05, 20.07],
    ];
    appendTrailPoint(trail, [-40, 150]);
    expect(trail).toEqual([[-40, 150]]);
  });

  it("joins a point a few minutes of travel away, as after a short gap", () => {
    const trail: TrailPoint[] = [[0, 0]];
    appendTrailPoint(trail, [5, 8]);
    expect(trail).toHaveLength(2);
  });

  it("keeps about one orbit and drops the oldest positions first", () => {
    const trail: TrailPoint[] = [];
    for (let i = 0; i < MAX_TRAIL_POINTS + 25; i++) appendTrailPoint(trail, [0, i * 0.001]);
    expect(trail).toHaveLength(MAX_TRAIL_POINTS);
    expect(trail[0][1]).toBeCloseTo(0.025, 6);
  });

  it("honours a smaller limit", () => {
    const trail: TrailPoint[] = [];
    for (let i = 0; i < 10; i++) appendTrailPoint(trail, [0, i * 0.01], 4);
    expect(trail.map((p) => p[1])).toEqual([0.06, 0.07, 0.08, 0.09]);
  });
});
