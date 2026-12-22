/**
 * Settings for the wall display (/next/display).
 *
 * A wall display has nobody at the keyboard, so everything it can be told is
 * told once, in its address: ?lang=fr&units=imperial&clock=local&dwell=30
 * &scene=crew&lat=53.55&lon=-113.49
 */

export const DISPLAY_SCENES = ["orbit", "station", "crew", "sky", "systems"] as const;
export type DisplayScene = (typeof DISPLAY_SCENES)[number];

export const DEFAULT_DWELL_SECONDS = 20;
export const MIN_DWELL_SECONDS = 5;
export const MAX_DWELL_SECONDS = 600;

export interface DisplayConfig {
  /** How long each scene stays up, in milliseconds. */
  dwellMs: number;
  /** A scene to open on and hold, or null to rotate from the first. */
  scene: DisplayScene | null;
  locale: "en" | "fr" | null;
  units: "metric" | "imperial" | null;
  clock: "utc" | "local" | null;
  /** Where the screen is, for pass predictions. Rounded to about a kilometre. */
  coords: { lat: number; lon: number } | null;
}

function oneOf<T extends string>(value: string | null, allowed: readonly T[]): T | null {
  const v = (value ?? "").trim().toLowerCase();
  return (allowed as readonly string[]).includes(v) ? (v as T) : null;
}

/** A finite number within [min, max], or null. An empty value is not zero. */
function numberIn(value: string | null, min: number, max: number): number | null {
  if (value === null || value.trim() === "") return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= min && n <= max ? n : null;
}

/** Read the settings from an address's query string. Anything unusable is ignored. */
export function parseDisplayConfig(search: string): DisplayConfig {
  const params = new URLSearchParams(search);

  const dwell = numberIn(params.get("dwell"), 0, Number.MAX_SAFE_INTEGER);
  const dwellSeconds =
    dwell === null ? DEFAULT_DWELL_SECONDS : Math.min(Math.max(dwell, MIN_DWELL_SECONDS), MAX_DWELL_SECONDS);

  const lat = numberIn(params.get("lat"), -90, 90);
  const lon = numberIn(params.get("lon"), -180, 180);

  return {
    dwellMs: Math.round(dwellSeconds * 1000),
    scene: oneOf(params.get("scene"), DISPLAY_SCENES),
    locale: oneOf(params.get("lang"), ["en", "fr"] as const),
    units: oneOf(params.get("units"), ["metric", "imperial"] as const),
    clock: oneOf(params.get("clock"), ["utc", "local"] as const),
    coords:
      lat === null || lon === null ? null : { lat: Math.round(lat * 100) / 100, lon: Math.round(lon * 100) / 100 },
  };
}

/** The scene after `current`, going round. A scene that is not on offer leads to the first. */
export function nextScene(available: readonly DisplayScene[], current: DisplayScene): DisplayScene {
  if (available.length === 0) return current;
  const i = available.indexOf(current);
  return available[(i + 1) % available.length];
}

export const COMPASS_POINTS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"] as const;
export type CompassPoint = (typeof COMPASS_POINTS)[number];

/** The nearest of eight compass points to an azimuth in degrees (0 = north, 90 = east). */
export function compassPoint(azimuthDeg: number): CompassPoint {
  const wrapped = ((azimuthDeg % 360) + 360) % 360;
  return COMPASS_POINTS[Math.round(wrapped / 45) % 8];
}
