/**
 * ISS Pass Detail
 *
 * The pass list (pass-predictor.ts) gives the start, peak and end of each
 * pass. This works out the rest for one pass: the whole path across the
 * observer's sky, horizon to horizon, and whether anything can be seen.
 *
 * A pass can be seen by eye only when two things hold at once: the station is
 * in sunlight, and the observer's sky is dark. The list takes its verdict for
 * each pass from here, so a pass in the list and its detail always agree.
 */

import {
  twoline2satrec,
  propagate,
  gstime,
  eciToEcf,
  ecfToLookAngles,
  degreesToRadians,
  sunPos,
  shadowFraction,
} from "satellite.js";

import type { PassDetail, PassSample, PassSky, PassVisibility } from "@/lib/types";
import { tleEpochToMs } from "./tle-poller";
import type { TleData } from "./tle-poller";

// ─── Constants ───────────────────────────────────────────────────────────────

/** Seconds between samples. Finer than the list's 30 seconds. */
export const DETAIL_STEP_SECONDS = 5;

/** The longest pass window that is worked out, in ms. A real pass is under 12 minutes. */
export const MAX_PASS_WINDOW_MS = 30 * 60 * 1000;

/** How far either side of the listed window the path is followed down to the horizon. */
const HORIZON_SEARCH_MS = 8 * 60 * 1000;

/** The Sun this far below the horizon ends civil twilight: the sky is dark enough. */
const DARK_SKY_SUN_ELEVATION = -6;

const KM_PER_AU = 149_597_870.7;

// ─── Public API ──────────────────────────────────────────────────────────────

/** How dark the sky is for a given elevation of the Sun, in degrees. */
export function classifySky(sunElevation: number): PassSky {
  if (sunElevation > 0) return "daylight";
  if (sunElevation > DARK_SKY_SUN_ELEVATION) return "twilight";
  return "dark";
}

/** Whether a pass can be seen by eye, from the sky and whether the station is lit. */
export function classifyVisibility(sky: PassSky, sunlitWhileUp: boolean): PassVisibility {
  if (!sunlitWhileUp) return "shadow";
  if (sky === "daylight") return "daylight";
  if (sky === "twilight") return "twilight";
  return "visible";
}

/** The Sun's elevation above the horizon at a place and time, in degrees. */
export function sunElevationAt(lat: number, lon: number, t: number): number {
  const observer = { latitude: degreesToRadians(lat), longitude: degreesToRadians(lon), height: 0 };
  const { rsun } = sunPos(toJulian(t));
  const sunKm = { x: rsun.x * KM_PER_AU, y: rsun.y * KM_PER_AU, z: rsun.z * KM_PER_AU };
  const look = ecfToLookAngles(observer, eciToEcf(sunKm, gstime(new Date(t))));
  return (look.elevation * 180) / Math.PI;
}

/** Whether the station, at a position in ECI km, is in sunlight at a time. */
export function isSunlit(position: Parameters<typeof shadowFraction>[1], t: number): boolean {
  return shadowFraction(sunPos(toJulian(t)).rsun, position) < 0.5;
}

/**
 * Work out one pass in full.
 *
 * @param tle           - Current ISS TLE
 * @param lat           - Observer latitude in decimal degrees
 * @param lon           - Observer longitude in decimal degrees
 * @param riseTime      - Start of the pass as listed, Unix ms
 * @param setTime       - End of the pass as listed, Unix ms
 * @param minElevation  - The elevation the list was made with, in degrees
 * @returns             - The pass, or null when the station does not come
 *                        above the horizon in that window
 */
export function computePassDetail(
  tle: TleData,
  lat: number,
  lon: number,
  riseTime: number,
  setTime: number,
  minElevation = 10
): PassDetail | null {
  if (!(setTime >= riseTime) || setTime - riseTime > MAX_PASS_WINDOW_MS) return null;

  const satrec = twoline2satrec(tle.line1, tle.line2);
  const observer = {
    latitude: degreesToRadians(lat),
    longitude: degreesToRadians(lon),
    height: 0, // sea level, as the list assumes
  };

  const sampleAt = (t: number): PassSample | null => {
    const date = new Date(t);
    const position = propagate(satrec, date).position;
    if (!position || typeof position === "boolean" || Number.isNaN(position.x)) return null;

    const look = ecfToLookAngles(observer, eciToEcf(position, gstime(date)));
    return {
      t,
      az: (((look.azimuth * 180) / Math.PI) % 360 + 360) % 360,
      el: (look.elevation * 180) / Math.PI,
      rangeKm: look.rangeSat,
      sunlit: isSunlit(position, t),
    };
  };

  // Samples sit on a grid that starts at the listed rise, so the listed times
  // are among them.
  const stepMs = DETAIL_STEP_SECONDS * 1000;
  const inWindow: PassSample[] = [];
  for (let t = riseTime; t <= setTime; t += stepMs) {
    const sample = sampleAt(t);
    if (sample) inWindow.push(sample);
  }
  if (inWindow.length === 0) return null;

  const peak = inWindow.reduce((best, s) => (s.el > best.el ? s : best));
  if (peak.el < 0) return null;

  // Follow the path out from the window, down to the horizon on both sides.
  const before: PassSample[] = [];
  for (let t = riseTime - stepMs; t >= riseTime - HORIZON_SEARCH_MS; t -= stepMs) {
    const sample = sampleAt(t);
    if (!sample || sample.el < 0) break;
    before.unshift(sample);
  }
  const after: PassSample[] = [];
  const lastT = inWindow[inWindow.length - 1].t;
  for (let t = lastT + stepMs; t <= lastT + HORIZON_SEARCH_MS; t += stepMs) {
    const sample = sampleAt(t);
    if (!sample || sample.el < 0) break;
    after.push(sample);
  }
  // A window given wider than the pass holds samples under the horizon: drop them.
  const exact = trimBelowHorizon([...before, ...inWindow, ...after], peak);

  // The listed part of the pass: everything joined to the peak that is high
  // enough. Found on the exact figures: rounded ones can lift a sample that is
  // just under the line onto it.
  const peakIndex = exact.indexOf(peak);
  let startIndex = peakIndex;
  while (startIndex > 0 && exact[startIndex - 1].el >= minElevation) startIndex--;
  let endIndex = peakIndex;
  while (endIndex < exact.length - 1 && exact[endIndex + 1].el >= minElevation) endIndex++;

  // What is sent is rounded to a tenth: of a degree, and of a kilometre.
  const samples = exact.map((s) => ({
    ...s,
    az: round1(s.az) % 360,
    el: Math.max(0, round1(s.el)),
    rangeKm: round1(s.rangeKm),
  }));

  let shadowEntry: PassSample | null = null;
  let shadowExit: PassSample | null = null;
  for (let i = 1; i < samples.length; i++) {
    if (samples[i - 1].sunlit && !samples[i].sunlit) shadowEntry ??= samples[i];
    if (!samples[i - 1].sunlit && samples[i].sunlit) shadowExit ??= samples[i];
  }

  const sunElevation = round1(sunElevationAt(lat, lon, peak.t));
  const sky = classifySky(sunElevation);
  const sunlitWhileUp = samples.slice(startIndex, endIndex + 1).some((s) => s.sunlit);

  return {
    samples,
    stepSeconds: DETAIL_STEP_SECONDS,
    minElevation,
    start: samples[startIndex],
    peak: samples[peakIndex],
    end: samples[endIndex],
    shadowEntry,
    shadowExit,
    sunElevation,
    sky,
    visibility: classifyVisibility(sky, sunlitWhileUp),
    tleEpoch: tleEpochToMs(tle.line1),
  };
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

/** Keep the unbroken run of samples at or above the horizon that holds the peak. */
function trimBelowHorizon(samples: PassSample[], peak: PassSample): PassSample[] {
  const peakIndex = samples.indexOf(peak);
  let from = peakIndex;
  while (from > 0 && samples[from - 1].el >= 0) from--;
  let to = peakIndex;
  while (to < samples.length - 1 && samples[to + 1].el >= 0) to++;
  return samples.slice(from, to + 1);
}

/** Unix ms as the Julian date that satellite.js sunPos() takes. */
function toJulian(t: number): number {
  return t / 86_400_000 + 2_440_587.5;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}
