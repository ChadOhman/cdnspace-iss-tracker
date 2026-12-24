/**
 * Tests for drawing across the date line.
 */

import { describe, it, expect } from "@jest/globals";
import {
  COVER_FROM,
  COVER_TO,
  WORLD_COPIES_EACH_SIDE,
  WORLD_OFFSETS,
  WorldFollower,
  copiesOfPath,
  copiesOfPoint,
  copyNearest,
  minZoomForWidth,
  shiftLon,
  unwrapPath,
  worldOf,
  wrapLon,
  type LatLon,
} from "../map-wrap";

describe("wrapLon", () => {
  it("leaves a longitude on the main copy exactly as it is", () => {
    for (const lon of [-180, -124.1647, 0, 179.999]) expect(wrapLon(lon)).toBe(lon);
  });

  it("brings any other longitude back onto the main copy", () => {
    expect(wrapLon(180)).toBe(-180);
    expect(wrapLon(190)).toBeCloseTo(-170);
    expect(wrapLon(-190)).toBeCloseTo(170);
    expect(wrapLon(540)).toBe(-180);
    expect(wrapLon(-484)).toBeCloseTo(-124);
    expect(wrapLon(725)).toBeCloseTo(5);
  });
});

describe("unwrapPath", () => {
  it("carries a track on past the date line instead of jumping back", () => {
    const eastward: LatLon[] = [[10, 178], [11, 179.5], [12, -179], [13, -177.5]];
    expect(unwrapPath(eastward).map((p) => p[1])).toEqual([178, 179.5, 181, 182.5]);

    const westward: LatLon[] = [[0, -179], [0, 179], [0, 177]];
    expect(unwrapPath(westward).map((p) => p[1])).toEqual([-179, -181, -183]);
  });

  it("leaves a track that does not cross alone, and keeps every latitude", () => {
    const track: LatLon[] = [[38.2, -124.2], [38.3, -124.1], [38.4, -124.0]];
    expect(unwrapPath(track)).toEqual(track);
  });

  it("never steps more than half way round the world", () => {
    const twoOrbits: LatLon[] = Array.from({ length: 400 }, (_, i) => [0, wrapLon(-124 + i * 2)] as LatLon);
    const line = unwrapPath(twoOrbits);
    for (let i = 1; i < line.length; i++) expect(Math.abs(line[i][1] - line[i - 1][1])).toBeLessThanOrEqual(180);
    expect(line[line.length - 1][1]).toBeCloseTo(-124 + 399 * 2);
  });
});

describe("copiesOfPath", () => {
  /** The station a little east of the date line, with 90 minutes of track ahead of it. */
  const ahead: LatLon[] = Array.from({ length: 180 }, (_, i) => [0, wrapLon(-124 + (i + 1) * 1.875)] as LatLon);

  it("draws nothing for an empty path", () => {
    expect(copiesOfPath([])).toEqual([]);
  });

  it("draws each copy as one unbroken line", () => {
    const lines = copiesOfPath(ahead);
    for (const line of lines) {
      for (let i = 1; i < line.length; i++) expect(Math.abs(line[i][1] - line[i - 1][1])).toBeLessThan(180);
    }
    // A copy that lies wholly inside the stretch drawn has every point of the track.
    expect(lines.filter((line) => line.length === ahead.length).length).toBeGreaterThanOrEqual(4);
  });

  it("puts every point on every copy of the world the overlays cover", () => {
    const drawn = new Set(copiesOfPath(ahead).flat().map(([, lon]) => lon.toFixed(3)));
    for (const [, lon] of ahead) {
      for (let k = -WORLD_COPIES_EACH_SIDE - 2; k <= WORLD_COPIES_EACH_SIDE + 2; k++) {
        const copy = wrapLon(lon) + 360 * k;
        if (copy >= COVER_FROM && copy <= COVER_TO) expect(drawn.has(copy.toFixed(3))).toBe(true);
      }
    }
  });

  it("shows the track on both sides of the date line in a view that straddles it", () => {
    // The view in the report: the station at 124 W, the map reaching west past 180.
    const west = -250;
    const east = 0;
    const visible = copiesOfPath(ahead)
      .flat()
      .filter(([, lon]) => lon >= west && lon <= east)
      .map(([, lon]) => lon);
    // The start of the track, east of the station on the main copy...
    expect(visible.some((lon) => lon > -124 && lon < -100)).toBe(true);
    // ...and its end, which has gone round the world and come back west of the date line.
    expect(visible.some((lon) => lon < -180)).toBe(true);
  });

  it("draws only the part of each copy that reaches the stretch asked for", () => {
    const whole = copiesOfPath(ahead);
    const part = copiesOfPath(ahead, -200, -100);
    const count = (lines: LatLon[][]) => lines.reduce((sum, line) => sum + line.length, 0);
    expect(count(part)).toBeLessThan(count(whole) / 5);

    // Every step of the full drawing that passes through the stretch is still there.
    const steps = (lines: LatLon[][]) =>
      lines.flatMap((line) => line.slice(1).map((p, i) => `${line[i][1].toFixed(3)}>${p[1].toFixed(3)}`));
    const have = new Set(steps(part));
    for (const line of whole) {
      for (let i = 1; i < line.length; i++) {
        const [a, b] = [line[i - 1][1], line[i][1]];
        if (Math.min(a, b) <= -100 && Math.max(a, b) >= -200) {
          expect(have.has(`${a.toFixed(3)}>${b.toFixed(3)}`)).toBe(true);
        }
      }
    }
    // And each line runs on past both ends of the stretch, or ends where the track does.
    for (const line of part) {
      const lons = line.map((p) => p[1]);
      const starts = whole.some((full) => full[0][1] === lons[0]);
      const ends = whole.some((full) => full[full.length - 1][1] === lons[lons.length - 1]);
      expect(starts || Math.min(...lons) < -200).toBe(true);
      expect(ends || Math.max(...lons) > -100).toBe(true);
    }
  });

  it("keeps a long straight line that passes right through a narrow stretch", () => {
    // From an observer in Fiji to the station off Chile: 116 degrees in one step.
    const sightline: LatLon[] = [[-17.7, 178], [-29.8, -65]];
    const lines = copiesOfPath(sightline, -150, -100);
    expect(lines).toEqual([[[-17.7, -182], [-29.8, -65]]]);
  });

  it("draws nothing for a single point, which is not a line", () => {
    expect(copiesOfPath([[0, 10]])).toEqual([]);
  });

  it("covers a path longer than one orbit", () => {
    const twoOrbits: LatLon[] = Array.from({ length: 360 }, (_, i) => [0, wrapLon(i * 2)] as LatLon);
    const copies = copiesOfPath(twoOrbits);
    const lons = copies.flat().map(([, lon]) => lon);
    expect(Math.min(...lons)).toBeLessThanOrEqual(COVER_FROM);
    expect(Math.max(...lons)).toBeGreaterThanOrEqual(COVER_TO);
  });
});

describe("copiesOfPoint, copyNearest and worldOf", () => {
  it("places a point once on each copy of the world", () => {
    expect(WORLD_OFFSETS).toEqual([-720, -360, 0, 360, 720]);
    expect(copiesOfPoint(38.2, -124)).toEqual([[38.2, -844], [38.2, -484], [38.2, -124], [38.2, 236], [38.2, 596]]);
    // A longitude given off the main copy lands on the same five places.
    expect(copiesOfPoint(38.2, 236).map((p) => p[1])).toEqual([-844, -484, -124, 236, 596]);
  });

  it("finds the copy of a place nearest another longitude, however far round", () => {
    expect(copyNearest(170, 150)).toBe(170);
    // Just east of the date line, the nearest copy of 170 E is the one at 190 W.
    expect(copyNearest(170, -175)).toBe(-190);
    expect(copyNearest(170, 5000)).toBe(170 + 360 * 13);
    expect(copyNearest(-190, 0)).toBe(170);
  });

  it("numbers the copies of the world from the main one", () => {
    expect(worldOf(0)).toBe(0);
    expect(worldOf(-180)).toBe(0);
    expect(worldOf(179.99)).toBe(0);
    expect(worldOf(180)).toBe(1);
    expect(worldOf(-180.01)).toBe(-1);
    expect(worldOf(-1106)).toBe(-3);
  });
});

describe("shiftLon", () => {
  it("moves a place, a line and several lines sideways, and nothing else", () => {
    expect(shiftLon([10, 20] as LatLon, 360)).toEqual([10, 380]);
    expect(shiftLon([[1, 2], [3, 4]] as LatLon[], -360)).toEqual([[1, -358], [3, -356]]);
    expect(shiftLon([[[1, 2]], [[3, 4], [5, 6]]] as LatLon[][], 720)).toEqual([[[1, 722]], [[3, 724], [5, 726]]]);
    expect(shiftLon([] as LatLon[], 360)).toEqual([]);
  });

  it("hands back the very same places when there is nothing to move", () => {
    const line: LatLon[] = [[1, 2], [3, 4]];
    expect(shiftLon(line, 0)).toBe(line);
  });
});

describe("WorldFollower", () => {
  /** A stand-in for the map: a view of some width whose middle can be moved. */
  function fakeMap(lng = 0, width = 216) {
    const handlers: Array<() => void> = [];
    const map = {
      lng,
      width,
      getCenter: () => ({ lng: map.lng }),
      getBounds: () => ({ getWest: () => map.lng - map.width / 2, getEast: () => map.lng + map.width / 2 }),
      on(_type: "move", handler: () => void) {
        handlers.push(handler);
      },
      moveTo(to: number, newWidth?: number) {
        map.lng = to;
        if (newWidth !== undefined) map.width = newWidth;
        handlers.forEach((handler) => handler());
      },
    };
    return map;
  }

  it("draws on the main copy while the view is there", () => {
    const map = fakeMap(-124);
    const follower = new WorldFollower(map);
    let drawn: LatLon[] = [];
    follower.place({}, copiesOfPoint(3.7, -91.8), (at) => (drawn = at));
    expect(drawn.map((p) => p[1])).toEqual([-811.8, -451.8, -91.8, 268.2, 628.2]);
    expect(follower.shift).toBe(0);
  });

  it("draws again, moved across, when the view goes on to another copy", () => {
    const map = fakeMap(-170);
    const follower = new WorldFollower(map);
    let drawn: LatLon[] = [];
    let draws = 0;
    follower.place({}, copiesOfPoint(0, 10), (at) => {
      drawn = at;
      draws++;
    });

    map.moveTo(-179);
    expect(draws).toBe(1); // still the main copy: nothing to do

    map.moveTo(-181);
    expect(draws).toBe(2);
    expect(drawn.map((p) => p[1])).toEqual([-1070, -710, -350, 10, 370]);

    map.moveTo(-1106); // a hard fling, three worlds west
    expect(drawn.map((p) => p[1])).toEqual([-1790, -1430, -1070, -710, -350]);

    map.moveTo(40); // the map jumps back to the main copy
    expect(drawn.map((p) => p[1])).toEqual([-710, -350, 10, 370, 730]);
  });

  it("starts on the copy the view is already on", () => {
    const follower = new WorldFollower(fakeMap(400));
    let drawn: LatLon = [0, 0];
    follower.place({}, [5, 10] as LatLon, (at) => (drawn = at));
    expect(drawn).toEqual([5, 370]);
  });

  it("keeps only the latest drawing for each thing, and none for a thing forgotten", () => {
    const map = fakeMap(0);
    const follower = new WorldFollower(map);
    const marker = {};
    const gone = {};
    const goneTrack = {};
    const seen: string[] = [];
    follower.place(marker, [0, 1] as LatLon, (at) => seen.push(`old ${at[1]}`));
    follower.place(marker, [0, 2] as LatLon, (at) => seen.push(`new ${at[1]}`));
    follower.place(gone, [0, 3] as LatLon, (at) => seen.push(`gone ${at[1]}`));
    follower.placePath(goneTrack, [[0, 0], [0, 1]], () => seen.push("gone track"));
    follower.forget(gone);
    follower.forget(goneTrack);
    seen.length = 0;
    map.moveTo(360);
    expect(seen).toEqual(["new 362"]);
  });

  it("covers every copy of a place a view four worlds wide can show, wherever the view is", () => {
    const map = fakeMap(0, 1440);
    const follower = new WorldFollower(map);
    let drawn: LatLon[] = [];
    follower.place({}, copiesOfPoint(0, -65), (at) => (drawn = at));
    for (const middle of [0, 179.9, -180, 180, -181, 539, -1106, 12345.6, -98765.4]) {
      map.moveTo(middle);
      const have = drawn.map(([, lon]) => lon);
      for (let copy = copyNearest(-65, middle - 720); copy <= middle + 720; copy += 360) {
        if (copy >= middle - 720) expect(have).toContain(copy);
      }
    }
  });

  /** Ninety minutes of track ahead of the station, as the maps draw it. */
  const track: LatLon[] = Array.from({ length: 180 }, (_, i) => [0, wrapLon(-124 + (i + 1) * 1.875)] as LatLon);
  const pointCount = (lines: LatLon[][]) => lines.reduce((sum, line) => sum + line.length, 0);

  /** Every step of every copy of the track that passes through the view is drawn. */
  function expectViewCovered(map: ReturnType<typeof fakeMap>, drawn: LatLon[][]) {
    const west = map.lng - map.width / 2;
    const east = map.lng + map.width / 2;
    const have = new Set(drawn.flatMap((line) => line.slice(1).map((p, i) => `${line[i][1].toFixed(3)}>${p[1].toFixed(3)}`)));
    for (const line of copiesOfPath(track, west - 360, east + 360)) {
      for (let i = 1; i < line.length; i++) {
        const [a, b] = [line[i - 1][1], line[i][1]];
        if (Math.min(a, b) <= east && Math.max(a, b) >= west) expect(have.has(`${a.toFixed(3)}>${b.toFixed(3)}`)).toBe(true);
      }
    }
  }

  it("draws a track across the view wherever the view goes", () => {
    const map = fakeMap(0);
    const follower = new WorldFollower(map);
    let drawn: LatLon[][] = [];
    follower.placePath({}, track, (lines) => (drawn = lines));
    expectViewCovered(map, drawn);

    for (const [middle, width] of [[30, 216], [179, 216], [181, 216], [-1106, 216], [-1106, 1440], [12345.6, 40], [12350, 2], [-98765.4, 720]]) {
      map.moveTo(middle, width);
      expectViewCovered(map, drawn);
    }
  });

  it("does not redraw a track for a small move, and does when the view reaches the end of it", () => {
    const map = fakeMap(0, 216);
    const follower = new WorldFollower(map);
    let draws = 0;
    follower.placePath({}, track, () => draws++);
    expect(draws).toBe(1);

    for (let lng = 0; lng <= 100; lng += 10) map.moveTo(lng);
    expect(draws).toBe(1); // the margin is half the view: 108 degrees

    map.moveTo(120);
    expect(draws).toBe(2);
  });

  it("draws far fewer points than every copy of the track would take", () => {
    const map = fakeMap(-124, 216);
    const follower = new WorldFollower(map);
    let drawn: LatLon[][] = [];
    follower.placePath({}, track, (lines) => (drawn = lines));
    expect(pointCount(drawn)).toBeLessThan(pointCount(copiesOfPath(track)) / 2);
  });

  it("draws less again once the view has zoomed well in", () => {
    const map = fakeMap(-100, 1440);
    const follower = new WorldFollower(map);
    let drawn: LatLon[][] = [];
    follower.placePath({}, track, (lines) => (drawn = lines));
    const zoomedOut = pointCount(drawn);
    map.moveTo(-100, 20);
    expect(pointCount(drawn)).toBeLessThan(zoomedOut / 5);
    expectViewCovered(map, drawn);
  });

  it("draws a track that is added to in place as it then stands", () => {
    const map = fakeMap(0);
    const follower = new WorldFollower(map);
    const trail: LatLon[] = [[0, 0], [0, 1]];
    let drawn: LatLon[][] = [];
    follower.placePath({}, trail, (lines) => (drawn = lines));
    trail.push([0, 2]);
    map.moveTo(500);
    expect(drawn.some((line) => line.length === 3)).toBe(true);
  });
});

describe("minZoomForWidth", () => {
  it("never lets a view be wider than the copies drawn", () => {
    for (const width of [240, 400, 670, 1024, 1025, 1211, 2048, 2049, 3440]) {
      const zoom = minZoomForWidth(width);
      const degreesAcross = (width / (256 * 2 ** zoom)) * 360;
      // With the middle of the view anywhere on a copy, both edges are within the copies drawn round it.
      expect(-180 - degreesAcross / 2).toBeGreaterThanOrEqual(COVER_FROM);
      expect(180 + degreesAcross / 2).toBeLessThanOrEqual(COVER_TO);
      // And it is the furthest out that allows.
      if (zoom > 0) expect((width / (256 * 2 ** (zoom - 1))) * 360).toBeGreaterThan(COVER_TO - COVER_FROM - 360);
    }
  });

  it("leaves ordinary maps free to zoom right out", () => {
    expect(minZoomForWidth(400)).toBe(0);
    expect(minZoomForWidth(1024)).toBe(0);
    expect(minZoomForWidth(1211)).toBe(1);
    expect(minZoomForWidth(3440)).toBe(2);
  });
});
