/**
 * The visitor's observing place for the ground track page, kept in this browser.
 *
 * The page reads it through `useSyncExternalStore`, so the first draw in the
 * browser matches what the server sent (no place), and the saved place is
 * applied straight after. Reading storage while rendering made the two differ.
 */

export type ObserverLoc = { lat: number; lon: number; altitudeM?: number };
export type AltUnit = "m" | "ft";

export const OBSERVER_STORAGE_KEY = "iss-observer-loc";
export const ALT_UNIT_STORAGE_KEY = "iss-observer-alt-unit";
export const DEFAULT_ALT_UNIT: AltUnit = "m";

const CHANGE_EVENT = "iss-observer:change";
const FEET_PER_METRE = 3.28084;

/** The stored text as a place. Anything that is not a place on Earth is no place. */
export function parseObserver(raw: string | null | undefined): ObserverLoc | null {
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== "object" || value === null) return null;
    const { lat, lon, altitudeM } = value as Record<string, unknown>;
    if (typeof lat !== "number" || !Number.isFinite(lat) || lat < -90 || lat > 90) return null;
    if (typeof lon !== "number" || !Number.isFinite(lon) || lon < -180 || lon > 180) return null;
    return typeof altitudeM === "number" && Number.isFinite(altitudeM) ? { lat, lon, altitudeM } : { lat, lon };
  } catch {
    return null;
  }
}

/** The stored text as a unit. Anything that is not feet is metres. */
export function parseAltUnit(raw: string | null | undefined): AltUnit {
  return raw === "ft" ? "ft" : DEFAULT_ALT_UNIT;
}

/** A height above sea level as the whole number shown in the altitude box. */
export function altitudeText(altitudeM: number, unit: AltUnit): string {
  return (unit === "ft" ? altitudeM * FEET_PER_METRE : altitudeM).toFixed(0);
}

/** What is typed in the altitude box, in metres. */
export function altitudeToMetres(value: number, unit: AltUnit): number {
  return unit === "ft" ? value / FEET_PER_METRE : value;
}

// Values that storage refused. They still apply until the page is closed.
const unsaved = new Map<string, string>();

function readRaw(key: string): string | null {
  const held = unsaved.get(key);
  if (held !== undefined) return held;
  try {
    return window.localStorage.getItem(key);
  } catch {
    // Storage can be blocked; the page still works with no saved place.
    return null;
  }
}

function writeRaw(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
    unsaved.delete(key);
  } catch {
    unsaved.set(key, value);
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

// The same stored text gives back the same object, as `useSyncExternalStore` needs.
let lastRaw: string | null | undefined;
let lastObserver: ObserverLoc | null = null;

export function readStoredObserver(): ObserverLoc | null {
  if (typeof window === "undefined") return null;
  const raw = readRaw(OBSERVER_STORAGE_KEY);
  if (raw !== lastRaw) {
    lastRaw = raw;
    lastObserver = parseObserver(raw);
  }
  return lastObserver;
}

/** Save the place and tell everything on this page that reads it. */
export function storeObserver(loc: ObserverLoc): void {
  if (typeof window === "undefined") return;
  writeRaw(OBSERVER_STORAGE_KEY, JSON.stringify(loc));
}

export function readStoredAltUnit(): AltUnit {
  if (typeof window === "undefined") return DEFAULT_ALT_UNIT;
  return parseAltUnit(readRaw(ALT_UNIT_STORAGE_KEY));
}

/** Save the unit and tell everything on this page that reads it. */
export function storeAltUnit(unit: AltUnit): void {
  if (typeof window === "undefined") return;
  writeRaw(ALT_UNIT_STORAGE_KEY, unit);
}

/** Call `onChange` when the place or the unit changes, on this page or in another tab. */
export function subscribeObserver(onChange: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}
