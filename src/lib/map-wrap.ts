/**
 * Drawing on a map that repeats sideways.
 *
 * The map's imagery repeats every 360 degrees of longitude, so a view near the
 * date line shows two copies of the world side by side, and a map can be
 * dragged round the world as many times as you like. Anything drawn only
 * between 180 W and 180 E stops dead at the date line: the shading ends, a
 * track is cut, and the station has no marker on the far side.
 *
 * So every overlay is drawn once on the copy of the world the middle of the
 * view is on, and once on each of the two copies either side of it. When the
 * view moves on to another copy, the overlays move with it (`WorldFollower`).
 * That is always enough as long as the view is no wider than four worlds,
 * which the map's furthest zoom out guarantees (`minZoomForWidth`).
 *
 * The tracks are the one costly thing: thousands of points, redrawn every
 * second. They are drawn only across the stretch of map in view and a margin
 * round it, and drawn afresh when the view reaches the end of that stretch.
 */

/** [latitude, longitude] in degrees. */
export type LatLon = [number, number];

/** Copies of the world drawn on each side of the main one. */
export const WORLD_COPIES_EACH_SIDE = 2;

/** How far each copy sits from the main one, in degrees of longitude. */
export const WORLD_OFFSETS: readonly number[] = Array.from(
  { length: 2 * WORLD_COPIES_EACH_SIDE + 1 },
  (_, i) => (i - WORLD_COPIES_EACH_SIDE) * 360
);

/** The longitudes the overlays cover: the main copy and the copies beside it. */
export const COVER_FROM = -180 - 360 * WORLD_COPIES_EACH_SIDE;
export const COVER_TO = 180 + 360 * WORLD_COPIES_EACH_SIDE;

/** A longitude on the main copy of the world, from -180 up to but not including 180. */
export function wrapLon(lon: number): number {
  if (lon >= -180 && lon < 180) return lon;
  return ((((lon + 180) % 360) + 360) % 360) - 180;
}

/**
 * The longitudes of a path, running on past 180 instead of jumping back to
 * -180. Each step takes the short way round.
 */
function unwrapLons(points: readonly LatLon[]): number[] {
  const lons = new Array<number>(points.length);
  let prev = 0;
  for (let i = 0; i < points.length; i++) {
    const lon = points[i][1];
    prev = i === 0 ? lon : prev + wrapLon(lon - prev);
    lons[i] = prev;
  }
  return lons;
}

/**
 * The same path with longitudes that run on past 180 instead of jumping back
 * to -180, so a line through its points crosses the date line instead of
 * doubling back across the whole map. Each step takes the short way round.
 */
export function unwrapPath(points: readonly LatLon[]): LatLon[] {
  const lons = unwrapLons(points);
  return points.map(([lat], i) => [lat, lons[i]] as LatLon);
}

/**
 * A path as the lines to draw between two longitudes: every copy of the path
 * that reaches that stretch of map, each cut down to the part of it that
 * does. A copy that crosses the stretch is one unbroken line, and a line
 * runs on to the first point past each end, so nothing stops short of it.
 */
export function copiesOfPath(points: readonly LatLon[], from = COVER_FROM, to = COVER_TO): LatLon[][] {
  const count = points.length;
  if (count < 2) return [];
  const lons = unwrapLons(points);
  let min = Infinity;
  let max = -Infinity;
  for (const lon of lons) {
    if (lon < min) min = lon;
    if (lon > max) max = lon;
  }
  const first = Math.ceil((from - max) / 360);
  const last = Math.floor((to - min) / 360);
  const lines: LatLon[][] = [];
  for (let k = first; k <= last; k++) {
    const by = 360 * k;
    if (min + by >= from && max + by <= to) {
      lines.push(points.map(([lat], i) => [lat, lons[i] + by] as LatLon));
      continue;
    }
    // A point is wanted if the step into it or out of it passes through the stretch.
    const lo = from - by;
    const hi = to - by;
    let run: LatLon[] | null = null;
    let stepIn = false;
    for (let i = 0; i < count; i++) {
      const a = lons[i];
      let stepOut = false;
      if (i + 1 < count) {
        const b = lons[i + 1];
        stepOut = a < b ? a <= hi && b >= lo : b <= hi && a >= lo;
      }
      if (stepIn || stepOut) {
        if (!run) lines.push((run = []));
        run.push([points[i][0], a + by]);
      } else {
        run = null;
      }
      stepIn = stepOut;
    }
  }
  return lines;
}

/** One place on every copy of the world, in the order of WORLD_OFFSETS. */
export function copiesOfPoint(lat: number, lon: number): LatLon[] {
  const main = wrapLon(lon);
  return WORLD_OFFSETS.map((offset) => [lat, main + offset] as LatLon);
}

/** The copy of that longitude which is nearest another longitude, on whichever copy of the world that is. */
export function copyNearest(lon: number, toLon: number): number {
  const main = wrapLon(lon);
  return main + 360 * Math.round((toLon - main) / 360);
}

/** Which copy of the world a longitude is on: 0 for the main one, 1 for the next one east. */
export function worldOf(lon: number): number {
  return Math.floor((lon + 180) / 360);
}

/** A place, a line, or several lines. */
export type Coords = LatLon | LatLon[] | LatLon[][];

/** The same places, moved sideways by a number of degrees. */
export function shiftLon<T extends Coords>(coords: T, by: number): T {
  if (by === 0) return coords;
  const shift = (c: Coords): Coords =>
    typeof c[0] === "number"
      ? [c[0], (c as LatLon)[1] + by]
      : (c as LatLon[] | LatLon[][]).map((inner) => shift(inner) as LatLon & LatLon[]);
  return shift(coords) as T;
}

/** The part of a map this needs: where its view is, and to be told when it moves. */
export interface FollowedMap {
  getCenter(): { lng: number };
  getBounds(): { getWest(): number; getEast(): number };
  on(type: "move", handler: () => void): unknown;
}

/** The least margin drawn either side of the view, in degrees. */
const LEAST_MARGIN = 45;

/**
 * Keeps what is drawn on a map on the copies of the world around the view.
 *
 * Places and shapes are handed over as they sit on the main copy and its
 * neighbours (what `copiesOfPoint` returns). They are drawn moved across to
 * the copy the middle of the view is on, and drawn again each time the view
 * moves on to another copy, however it got there: a drag, a fling, a zoom
 * about a point off to one side, or a jump made by the map itself.
 *
 * Tracks are handed over as plain paths and drawn across the view and a
 * margin round it, then drawn afresh when the view reaches the end of that.
 */
export class WorldFollower {
  private world: number;
  private from = 0;
  private to = 0;
  private readonly placed = new Map<object, (shift: number) => void>();
  private readonly paths = new Map<object, () => void>();

  constructor(private readonly map: FollowedMap) {
    this.world = worldOf(map.getCenter().lng);
    this.stretch();
    map.on("move", () => this.follow());
  }

  /** Degrees between the main copy of the world and the one in view. */
  get shift(): number {
    return 360 * this.world;
  }

  /**
   * Draw a place or a shape now, and again whenever the view moves to another
   * copy. `key` names what is drawn, so the next call for it replaces this one.
   */
  place<T extends Coords>(key: object, coords: T, draw: (shifted: T) => void): void {
    const redraw = (shift: number) => draw(shiftLon(coords, shift));
    this.placed.set(key, redraw);
    redraw(this.shift);
  }

  /**
   * Draw a track now, and again whenever the view reaches the end of what was
   * drawn. The path is read afresh each time, so one that is added to in
   * place is drawn as it then stands.
   */
  placePath(key: object, path: readonly LatLon[], draw: (lines: LatLon[][]) => void): void {
    const redraw = () => draw(copiesOfPath(path, this.from, this.to));
    this.paths.set(key, redraw);
    redraw();
  }

  /** Stop redrawing something that has been taken off the map. */
  forget(key: object): void {
    this.placed.delete(key);
    this.paths.delete(key);
  }

  private follow(): void {
    const world = worldOf(this.map.getCenter().lng);
    if (world !== this.world) {
      this.world = world;
      for (const redraw of this.placed.values()) redraw(this.shift);
    }
    if (this.stretch()) {
      for (const redraw of this.paths.values()) redraw();
    }
  }

  /**
   * Settle the stretch of map the tracks are drawn across: the view and a
   * margin of half its width each side. It is left alone while the view is
   * inside it, unless the view has shrunk to a small part of it, which would
   * leave far more drawn than is needed. Says whether it changed.
   */
  private stretch(): boolean {
    const bounds = this.map.getBounds();
    const west = bounds.getWest();
    const east = bounds.getEast();
    const margin = Math.max((east - west) / 2, LEAST_MARGIN);
    const fresh = east - west + 2 * margin;
    const inside = west >= this.from && east <= this.to;
    if (inside && this.to - this.from <= 3 * fresh) return false;
    this.from = west - margin;
    this.to = east + margin;
    return true;
  }
}

/**
 * The furthest a map this wide may zoom out. Past it, the view would reach
 * beyond the copies drawn either side of the one its middle is on. The world
 * is 256 px wide at zoom 0 and doubles with each level.
 */
export function minZoomForWidth(widthPx: number): number {
  const widestWorlds = 2 * WORLD_COPIES_EACH_SIDE;
  return Math.max(0, Math.ceil(Math.log2(Math.max(widthPx, 1) / (256 * widestWorlds))));
}
