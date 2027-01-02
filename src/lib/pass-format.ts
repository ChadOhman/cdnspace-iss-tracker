/**
 * How a pass is written out: directions, lengths of time and the countdown.
 * Plain functions, so the list and the detail window say things the same way.
 */

import type { PassVisibility } from "@/lib/types";

/** Whether a pass can be seen, in words: the answer, and why when it is not a plain yes. */
export interface VisibilityWords {
  seen: "yes" | "maybe" | "no";
  headline: string;
  reason: string | null;
}

const VISIBILITY_WORDS: Record<PassVisibility, VisibilityWords> = {
  visible: { seen: "yes", headline: "Visible by eye", reason: null },
  twilight: { seen: "maybe", headline: "May be visible", reason: "twilight" },
  daylight: { seen: "no", headline: "Not visible by eye", reason: "daylight" },
  shadow: { seen: "no", headline: "Not visible by eye", reason: "Earth's shadow" },
};

export function visibilityWords(visibility: PassVisibility): VisibilityWords {
  return VISIBILITY_WORDS[visibility];
}

/** The whole answer on one line, such as "Not visible by eye · Earth's shadow". */
export function visibilityLine(visibility: PassVisibility): string {
  const { headline, reason } = VISIBILITY_WORDS[visibility];
  return reason ? `${headline} · ${reason}` : headline;
}

const COMPASS_POINTS = [
  "N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE",
  "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW",
];

/** The compass point nearest an azimuth in degrees, such as "SW". */
export function compassPoint(deg: number): string {
  return COMPASS_POINTS[((Math.round(deg / 22.5) % 16) + 16) % 16];
}

/** An azimuth as degrees and compass point, such as "227° SW". */
export function formatAzimuth(deg: number): string {
  return `${Math.round(deg)}° ${compassPoint(deg)}`;
}

/** A length of time in ms as "2d 3h", "3h 12m", "12m 05s" or "45s". */
export function formatSpan(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const d = Math.floor(total / 86400);
  const h = Math.floor((total % 86400) / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${String(s).padStart(2, "0")}s`;
  return `${s}s`;
}

export type PassPhase = "upcoming" | "underway" | "ended";

/** Where the clock stands against a pass. */
export function passPhase(now: number, riseTime: number, setTime: number): PassPhase {
  if (now < riseTime) return "upcoming";
  if (now <= setTime) return "underway";
  return "ended";
}

/** The countdown line for a pass: to its start, to its end, or that it is over. */
export function passCountdown(now: number, riseTime: number, setTime: number): string {
  const phase = passPhase(now, riseTime, setTime);
  if (phase === "upcoming") return `Starts in ${formatSpan(riseTime - now)}`;
  if (phase === "underway") return `Under way, ${formatSpan(setTime - now)} left`;
  return "This pass has ended";
}
