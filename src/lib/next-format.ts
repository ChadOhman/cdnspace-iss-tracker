/**
 * Plain-language formatting helpers for the redesigned dashboard.
 */

/** "51.1° S, 81.0° E" */
export function formatCoords(lat: number, lon: number): string {
  const ns = lat >= 0 ? "N" : "S";
  const ew = lon >= 0 ? "E" : "W";
  return `${Math.abs(lat).toFixed(1)}° ${ns}, ${Math.abs(lon).toFixed(1)}° ${ew}`;
}

/**
 * A countdown in the two most useful units: "43 s", "7 m 43 s", "5 h 04 m",
 * "2 d 3 h", "40 d". Negative or non-finite input reads as "0 s".
 */
export function formatDuration(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) return "0 s";
  const s = Math.floor(totalSeconds);
  if (s < 60) return `${s} s`;
  if (s < 3600) return `${Math.floor(s / 60)} m ${String(s % 60).padStart(2, "0")} s`;
  if (s < 86_400) {
    return `${Math.floor(s / 3600)} h ${String(Math.floor((s % 3600) / 60)).padStart(2, "0")} m`;
  }
  const days = Math.floor(s / 86_400);
  if (days < 3) return `${days} d ${Math.floor((s % 86_400) / 3600)} h`;
  return `${days} d`;
}

/** Orbital period given in minutes, as "92 m 54 s" (never rolled up into hours). */
export function formatPeriod(minutes: number): string {
  if (!Number.isFinite(minutes) || minutes <= 0) return "—";
  const total = Math.round(minutes * 60);
  return `${Math.floor(total / 60)} m ${String(total % 60).padStart(2, "0")} s`;
}

/** Whole days between two timestamps, never negative. */
export function daysBetween(fromMs: number, toMs: number): number {
  return Math.max(0, Math.floor((toMs - fromMs) / 86_400_000));
}
