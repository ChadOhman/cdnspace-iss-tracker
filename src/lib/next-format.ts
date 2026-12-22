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

type Translate = (key: string) => string;

/**
 * The server describes space weather in English words. These are the
 * translation keys for the words it can send (see classifyKp and
 * classifyRadiationRisk in the solar poller).
 */
const KP_LABEL_KEYS: Record<string, string> = {
  Quiet: "weather.quiet",
  Active: "weather.active",
  Storm: "weather.storm",
  "Severe Storm": "weather.severeStorm",
};
const RADIATION_RISK_KEYS: Record<string, string> = {
  low: "weather.low",
  moderate: "weather.moderate",
  high: "weather.high",
  severe: "weather.severe",
};

/** The Kp label in the reader's language. A word we do not know is shown as sent. */
export function kpLabelText(label: string, t: Translate): string {
  const key = KP_LABEL_KEYS[label];
  return key ? t(key) : label;
}

/**
 * The crew radiation risk in the reader's language, in lower case because it
 * ends a sentence ("Crew radiation risk: low"). An unknown level is shown as sent.
 */
export function radiationRiskText(risk: string, t: Translate, locale: string): string {
  const key = RADIATION_RISK_KEYS[risk];
  return key ? t(key).toLocaleLowerCase(locale) : risk;
}

/** With no message from the server for this long, what is on screen may be out of date. */
export const STREAM_DELAY_MS = 10 * 60 * 1000;

/**
 * True when the live stream has gone quiet: it has delivered something before,
 * and nothing for more than ten minutes. A connection can stay open and stall.
 */
export function isStreamDelayed(lastUpdateMs: number | null, nowMs: number | null): boolean {
  if (lastUpdateMs === null || nowMs === null) return false;
  return nowMs - lastUpdateMs > STREAM_DELAY_MS;
}
