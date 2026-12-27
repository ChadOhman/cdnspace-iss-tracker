/**
 * Plain-language formatting helpers for the redesigned dashboard.
 */

import type { Locale } from "./i18n";

/** The letters each language uses for the four hemispheres. West is "O" (ouest) in French. */
const HEMISPHERES: Record<Locale, { n: string; s: string; e: string; w: string }> = {
  en: { n: "N", s: "S", e: "E", w: "W" },
  fr: { n: "N", s: "S", e: "E", w: "O" },
};

/** "51.1° S, 81.0° E"; in French west is written "O" ("45.5° N, 113.5° O"). */
export function formatCoords(lat: number, lon: number, locale: Locale = "en"): string {
  const h = HEMISPHERES[locale];
  const ns = lat >= 0 ? h.n : h.s;
  const ew = lon >= 0 ? h.e : h.w;
  return `${Math.abs(lat).toFixed(1)}° ${ns}, ${Math.abs(lon).toFixed(1)}° ${ew}`;
}

/**
 * How each language abbreviates the units of time. French writes "j" for
 * days and "min" for minutes ("m" is the metre there).
 */
const TIME_UNITS: Record<Locale, { d: string; h: string; m: string; s: string }> = {
  en: { d: "d", h: "h", m: "m", s: "s" },
  fr: { d: "j", h: "h", m: "min", s: "s" },
};

/**
 * A countdown in the two most useful units: "43 s", "7 m 43 s", "5 h 04 m",
 * "2 d 3 h", "40 d" (in French "7 min 43 s", "5 h 04 min", "2 j 3 h", "40 j").
 * Negative or non-finite input reads as "0 s".
 */
export function formatDuration(totalSeconds: number, locale: Locale = "en"): string {
  const u = TIME_UNITS[locale];
  if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) return `0 ${u.s}`;
  const s = Math.floor(totalSeconds);
  if (s < 60) return `${s} ${u.s}`;
  if (s < 3600) return `${Math.floor(s / 60)} ${u.m} ${String(s % 60).padStart(2, "0")} ${u.s}`;
  if (s < 86_400) {
    return `${Math.floor(s / 3600)} ${u.h} ${String(Math.floor((s % 3600) / 60)).padStart(2, "0")} ${u.m}`;
  }
  const days = Math.floor(s / 86_400);
  if (days < 3) return `${days} ${u.d} ${Math.floor((s % 86_400) / 3600)} ${u.h}`;
  return `${days} ${u.d}`;
}

/**
 * Orbital period given in minutes, as "92 m 54 s" (never rolled up into
 * hours); in French "92 min 54 s".
 */
export function formatPeriod(minutes: number, locale: Locale = "en"): string {
  if (!Number.isFinite(minutes) || minutes <= 0) return "—";
  const u = TIME_UNITS[locale];
  const total = Math.round(minutes * 60);
  return `${Math.floor(total / 60)} ${u.m} ${String(total % 60).padStart(2, "0")} ${u.s}`;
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
