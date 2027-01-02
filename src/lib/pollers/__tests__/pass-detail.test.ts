/**
 * Tests for the detail of one ISS pass.
 */

import { describe, it, expect, jest, beforeAll, afterAll } from "@jest/globals";
import { predictPasses } from "../pass-predictor";
import {
  DETAIL_STEP_SECONDS,
  MAX_PASS_WINDOW_MS,
  classifySky,
  classifyVisibility,
  computePassDetail,
  sunElevationAt,
} from "../pass-detail";
import type { PassPrediction } from "@/lib/types";

// The element set the pass predictor's tests use (epoch 2024-04-09 12:00 UTC).
const SAMPLE_TLE = {
  line1:
    "1 25544U 98067A   24100.50000000  .00016717  00000-0  10270-3 0  9009",
  line2:
    "2 25544  51.6400 200.0000 0007417  35.5000 325.0000 15.49000000000009",
};
const TLE_EPOCH = Date.UTC(2024, 3, 9, 12, 0);

const MONTREAL_LAT = 45.5;
const MONTREAL_LON = -73.6;
const MIN_ELEV = 10;

// Two days of passes from the element set's own epoch, so the orbit is a true one.
let passes: PassPrediction[];
let clock: ReturnType<typeof jest.spyOn>;

beforeAll(() => {
  clock = jest.spyOn(Date, "now").mockReturnValue(TLE_EPOCH);
  passes = predictPasses(SAMPLE_TLE, MONTREAL_LAT, MONTREAL_LON, 48, MIN_ELEV);
});

afterAll(() => {
  clock.mockRestore();
});

const detailOf = (pass: PassPrediction) =>
  computePassDetail(SAMPLE_TLE, MONTREAL_LAT, MONTREAL_LON, pass.riseTime, pass.setTime, MIN_ELEV);

describe("classifySky", () => {
  it("calls the sky dark once the Sun is 6° down", () => {
    expect(classifySky(-6)).toBe("dark");
    expect(classifySky(-40)).toBe("dark");
  });

  it("calls it twilight between the horizon and 6° down", () => {
    expect(classifySky(-5.9)).toBe("twilight");
    expect(classifySky(0)).toBe("twilight");
  });

  it("calls it daylight when the Sun is up", () => {
    expect(classifySky(0.1)).toBe("daylight");
    expect(classifySky(60)).toBe("daylight");
  });
});

describe("classifyVisibility", () => {
  it("needs both a dark sky and a sunlit station", () => {
    expect(classifyVisibility("dark", true)).toBe("visible");
    expect(classifyVisibility("twilight", true)).toBe("twilight");
    expect(classifyVisibility("daylight", true)).toBe("daylight");
  });

  it("is shadow whenever the station is unlit, whatever the sky", () => {
    expect(classifyVisibility("dark", false)).toBe("shadow");
    expect(classifyVisibility("twilight", false)).toBe("shadow");
    expect(classifyVisibility("daylight", false)).toBe("shadow");
  });
});

describe("sunElevationAt", () => {
  it("puts the Sun overhead at the equator at noon on the equinox", () => {
    // 20 March 2024, 12:07 UTC: solar noon on the prime meridian that day.
    expect(sunElevationAt(0, 0, Date.UTC(2024, 2, 20, 12, 7))).toBeGreaterThan(88);
  });

  it("puts the Sun far below the horizon at midnight in a northern winter", () => {
    // Edmonton, 2 January, 07:30 UTC is half past midnight local time.
    expect(sunElevationAt(53.55, -113.49, Date.UTC(2027, 0, 2, 7, 30))).toBeLessThan(-40);
  });

  it("puts the Sun up at local noon", () => {
    // Edmonton, 2 July, 19:40 UTC is about solar noon.
    expect(sunElevationAt(53.55, -113.49, Date.UTC(2026, 6, 2, 19, 40))).toBeGreaterThan(55);
  });
});

describe("computePassDetail", () => {
  it("has passes to work with", () => {
    expect(passes.length).toBeGreaterThan(3);
  });

  it("follows each pass from horizon to horizon in even steps", () => {
    for (const pass of passes) {
      const detail = detailOf(pass);
      expect(detail).not.toBeNull();
      const { samples } = detail!;
      expect(detail!.stepSeconds).toBe(DETAIL_STEP_SECONDS);
      for (let i = 1; i < samples.length; i++) {
        expect(samples[i].t - samples[i - 1].t).toBe(DETAIL_STEP_SECONDS * 1000);
      }
      for (const s of samples) {
        expect(s.el).toBeGreaterThanOrEqual(0);
        expect(s.az).toBeGreaterThanOrEqual(0);
        expect(s.az).toBeLessThan(360);
        expect(s.rangeKm).toBeGreaterThan(300);
      }
      // The ends are at the horizon: the station climbs well under 2° in a step there.
      expect(samples[0].el).toBeLessThan(2);
      expect(samples[samples.length - 1].el).toBeLessThan(2);
    }
  });

  it("agrees with the pass list on the part that is listed", () => {
    for (const pass of passes) {
      const { start, peak, end, minElevation } = detailOf(pass)!;
      expect(minElevation).toBe(MIN_ELEV);
      // The list steps 30 seconds, so the finer path starts and ends within one such step.
      expect(start.t).toBeLessThanOrEqual(pass.riseTime);
      expect(pass.riseTime - start.t).toBeLessThan(30_000);
      expect(end.t).toBeLessThan(pass.setTime);
      expect(pass.setTime - end.t).toBeLessThanOrEqual(30_000);
      expect(start.el).toBeGreaterThanOrEqual(MIN_ELEV);
      expect(end.el).toBeGreaterThanOrEqual(MIN_ELEV);
      // A finer search finds a peak at least as high.
      expect(peak.el).toBeGreaterThanOrEqual(pass.maxElevation - 0.1);
      expect(Math.abs(peak.t - pass.maxTime)).toBeLessThanOrEqual(30_000);
      expect(start.t).toBeLessThanOrEqual(peak.t);
      expect(peak.t).toBeLessThanOrEqual(end.t);
    }
  });

  it("reports sunlight, the sky and the verdict consistently", () => {
    for (const pass of passes) {
      const detail = detailOf(pass)!;
      const listed = detail.samples.filter((s) => s.t >= detail.start.t && s.t <= detail.end.t);
      expect(detail.sky).toBe(classifySky(detail.sunElevation));
      expect(detail.visibility).toBe(classifyVisibility(detail.sky, listed.some((s) => s.sunlit)));
      expect(detail.sunElevation).toBeCloseTo(sunElevationAt(MONTREAL_LAT, MONTREAL_LON, detail.peak.t), 1);
      expect(detail.tleEpoch).toBe(TLE_EPOCH);
    }
  });

  it("marks where the station crosses into and out of Earth's shadow", () => {
    for (const pass of passes) {
      const { samples, shadowEntry, shadowExit } = detailOf(pass)!;
      const changes = samples.filter((s, i) => i > 0 && s.sunlit !== samples[i - 1].sunlit);
      expect(shadowEntry === null && shadowExit === null).toBe(changes.length === 0);
      if (shadowEntry) {
        expect(shadowEntry.sunlit).toBe(false);
        expect(samples[samples.indexOf(shadowEntry) - 1].sunlit).toBe(true);
      }
      if (shadowExit) {
        expect(shadowExit.sunlit).toBe(true);
        expect(samples[samples.indexOf(shadowExit) - 1].sunlit).toBe(false);
      }
    }
  });

  it("does not list every pass as visible: some are in daylight or in shadow", () => {
    const verdicts = new Set(passes.map((pass) => detailOf(pass)!.visibility));
    expect(verdicts.size).toBeGreaterThan(1);
  });

  it("returns null when the station is not up in the window", () => {
    const [pass] = passes;
    const later = pass.setTime + 20 * 60 * 1000;
    expect(computePassDetail(SAMPLE_TLE, MONTREAL_LAT, MONTREAL_LON, later, later + 5 * 60 * 1000)).toBeNull();
  });

  it("returns null for a window that is too long or runs backwards", () => {
    const [pass] = passes;
    expect(
      computePassDetail(SAMPLE_TLE, MONTREAL_LAT, MONTREAL_LON, pass.riseTime, pass.riseTime + MAX_PASS_WINDOW_MS + 1)
    ).toBeNull();
    expect(computePassDetail(SAMPLE_TLE, MONTREAL_LAT, MONTREAL_LON, pass.setTime, pass.riseTime)).toBeNull();
  });

  it("keeps to the pass when the window is wider than it", () => {
    const [pass] = passes;
    const wide = computePassDetail(
      SAMPLE_TLE, MONTREAL_LAT, MONTREAL_LON,
      pass.riseTime - 10 * 60 * 1000, pass.setTime + 10 * 60 * 1000, MIN_ELEV
    )!;
    expect(wide.samples.every((s) => s.el >= 0)).toBe(true);
    expect(wide.peak.el).toBeCloseTo(detailOf(pass)!.peak.el, 0);
  });
});
