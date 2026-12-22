/**
 * The visitor's pass prediction settings, kept in this browser.
 *
 * The lowest a pass may peak above the horizon and still be listed. Every
 * place that asks for passes reads it from here, so they all list the same ones.
 */

export const MIN_ELEV_OPTIONS = [5, 10, 20] as const;
export type MinElev = (typeof MIN_ELEV_OPTIONS)[number];
export const DEFAULT_MIN_ELEV: MinElev = 10;
export const MIN_ELEV_STORAGE_KEY = "passPredictor.minElev";

const CHANGE_EVENT = "passPredictor:minElev";

/** The stored text as a setting. Anything that is not one of the choices is the default. */
export function parseMinElev(raw: string | null | undefined): MinElev {
  const parsed = raw ? parseInt(raw, 10) : NaN;
  return (MIN_ELEV_OPTIONS as readonly number[]).includes(parsed) ? (parsed as MinElev) : DEFAULT_MIN_ELEV;
}

export function readStoredMinElev(): MinElev {
  if (typeof window === "undefined") return DEFAULT_MIN_ELEV;
  try {
    return parseMinElev(window.localStorage.getItem(MIN_ELEV_STORAGE_KEY));
  } catch {
    // Storage can be blocked; the default still works.
    return DEFAULT_MIN_ELEV;
  }
}

/** Save the setting and tell everything on this page that reads it. */
export function storeMinElev(value: MinElev): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(MIN_ELEV_STORAGE_KEY, String(value));
  } catch {
    // Not saved; it still applies until the page is closed.
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

/** Call `onChange` when the setting changes, on this page or in another tab. */
export function subscribeMinElev(onChange: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

/** The address that lists passes for a place. Without a setting the server uses its own default. */
export function passesUrl(lat: string | number, lon: string | number, minElev?: number | null): string {
  const base = `/api/passes?lat=${lat}&lon=${lon}`;
  return minElev === null || minElev === undefined ? base : `${base}&minElev=${minElev}`;
}
