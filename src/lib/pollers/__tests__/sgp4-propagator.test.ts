/**
 * Tests for the SGP4 propagator.
 *
 * Uses a well-known ISS TLE from early 2024 to verify that the propagated
 * position and orbital elements are within physically plausible bounds.
 */

import { describe, it, expect } from "@jest/globals";
import { sunPos, jday } from "satellite.js";
import { propagateFromTle, unwrapRevolutionNumber } from "../sgp4-propagator";

// Sample ISS TLE (epoch ~2024-04-09 12:00 UTC)
const SAMPLE_TLE = {
  line1:
    "1 25544U 98067A   24100.50000000  .00016717  00000-0  10270-3 0  9009",
  line2:
    "2 25544  51.6400 200.0000 0007417  35.5000 325.0000 15.49000000000009",
};

// Propagate to the exact epoch of the TLE
const EPOCH_DATE = new Date("2024-04-09T12:00:00.000Z");

describe("propagateFromTle", () => {
  it("returns a non-null OrbitalState for a valid TLE", () => {
    const state = propagateFromTle(SAMPLE_TLE, EPOCH_DATE);
    expect(state).not.toBeNull();
  });

  describe("latitude", () => {
    it("is within [-90, 90]", () => {
      const state = propagateFromTle(SAMPLE_TLE, EPOCH_DATE)!;
      expect(state.lat).toBeGreaterThanOrEqual(-90);
      expect(state.lat).toBeLessThanOrEqual(90);
    });
  });

  describe("longitude", () => {
    it("is within [-180, 180]", () => {
      const state = propagateFromTle(SAMPLE_TLE, EPOCH_DATE)!;
      expect(state.lon).toBeGreaterThanOrEqual(-180);
      expect(state.lon).toBeLessThanOrEqual(180);
    });
  });

  describe("altitude", () => {
    it("is within ISS operational range [300, 500] km", () => {
      const state = propagateFromTle(SAMPLE_TLE, EPOCH_DATE)!;
      expect(state.altitude).toBeGreaterThan(300);
      expect(state.altitude).toBeLessThan(500);
    });
  });

  describe("velocity", () => {
    it("is within [7, 8] km/s (orbital velocity range for ISS)", () => {
      const state = propagateFromTle(SAMPLE_TLE, EPOCH_DATE)!;
      expect(state.velocity).toBeGreaterThan(7);
      expect(state.velocity).toBeLessThan(8);
    });
  });

  describe("inclination", () => {
    it("is approximately 51.64°", () => {
      const state = propagateFromTle(SAMPLE_TLE, EPOCH_DATE)!;
      expect(state.inclination).toBeCloseTo(51.64, 1);
    });
  });

  describe("period", () => {
    it("is within [90, 95] minutes for a ~408 km orbit", () => {
      const state = propagateFromTle(SAMPLE_TLE, EPOCH_DATE)!;
      expect(state.period).toBeGreaterThan(90);
      expect(state.period).toBeLessThan(95);
    });
  });

  describe("period in seconds", () => {
    it("is within [5400, 5700] seconds", () => {
      const state = propagateFromTle(SAMPLE_TLE, EPOCH_DATE)!;
      const periodSeconds = state.period * 60;
      expect(periodSeconds).toBeGreaterThan(5400);
      expect(periodSeconds).toBeLessThan(5700);
    });
  });

  describe("eccentricity", () => {
    it("is close to 0.0007417 (from TLE)", () => {
      const state = propagateFromTle(SAMPLE_TLE, EPOCH_DATE)!;
      expect(state.eccentricity).toBeCloseTo(0.0007417, 4);
    });
  });

  describe("apoapsis and periapsis", () => {
    it("apoapsis > periapsis", () => {
      const state = propagateFromTle(SAMPLE_TLE, EPOCH_DATE)!;
      expect(state.apoapsis).toBeGreaterThan(state.periapsis);
    });

    it("both are within ISS operational altitude range", () => {
      const state = propagateFromTle(SAMPLE_TLE, EPOCH_DATE)!;
      expect(state.apoapsis).toBeGreaterThan(350);
      expect(state.apoapsis).toBeLessThan(450);
      expect(state.periapsis).toBeGreaterThan(350);
      expect(state.periapsis).toBeLessThan(450);
    });
  });

  describe("isInSunlight", () => {
    it("is a boolean", () => {
      const state = propagateFromTle(SAMPLE_TLE, EPOCH_DATE)!;
      expect(typeof state.isInSunlight).toBe("boolean");
    });
  });

  describe("timestamp", () => {
    it("equals the input date in milliseconds", () => {
      const state = propagateFromTle(SAMPLE_TLE, EPOCH_DATE)!;
      expect(state.timestamp).toBe(EPOCH_DATE.getTime());
    });
  });

  it("returns null for a completely invalid TLE", () => {
    const badTle = { line1: "not a tle line 1", line2: "not a tle line 2" };
    // Should either return null or throw — we accept null
    const state = propagateFromTle(badTle, EPOCH_DATE);
    expect(state).toBeNull();
  });
});

describe("revolution number", () => {
  // Real catalogue set captured 2026-12-21 (revolution field 60068).
  const NORAD_2026 = {
    line1: "1 25544U 98067A   26354.80248596  .00003030  00000-0  61201-4 0  9992",
    line2: "2 25544  51.6321  96.4588 0006895 150.0174 210.1211 15.49933219600680",
  };
  // Planned-trajectory segment served by a mirror the same day (field reads 1).
  const SEGMENT_2027 = {
    line1: "1 25544C 98067A   27002.25486111 -.00067307  00000+0 -11719-2 0   603",
    line2: "2 25544  51.6333  34.7571 0006525 194.1908 217.0011 15.50111070    14",
  };
  const AT = new Date("2026-12-21T14:00:00.000Z");

  it("adds back the 100,000 the five-digit TLE field rolled over", () => {
    const state = propagateFromTle(NORAD_2026, AT)!;
    // 60068 at epoch + ~12 revolutions since, plus the 2016 rollover.
    expect(state.revolutionNumber).toBeGreaterThanOrEqual(160_075);
    expect(state.revolutionNumber).toBeLessThanOrEqual(160_085);
  });

  it("reports 0 (unknown) when the counter is not NORAD's", () => {
    expect(propagateFromTle(SEGMENT_2027, AT)!.revolutionNumber).toBe(0);
  });

  it("leaves a pre-rollover count alone", () => {
    // 2010-06-01: about 65,700 orbits flown, counter not yet wrapped.
    expect(unwrapRevolutionNumber(65_800, Date.UTC(2010, 5, 1))).toBe(65_800);
  });
});

describe("beta angle", () => {
  // Real catalogue set captured 2026-12-21; epoch 2026-12-20T19:15:34Z.
  const NORAD_2026 = {
    line1: "1 25544U 98067A   26354.80248596  .00003030  00000-0  61201-4 0  9992",
    line2: "2 25544  51.6321  96.4588 0006895 150.0174 210.1211 15.49933219600680",
  };
  const EPOCH_MS = Date.UTC(2026, 0, 1) + (354.80248596 - 1) * 86_400_000;
  const DEG = Math.PI / 180;
  const RAAN_AT_EPOCH = 96.4588;
  const INCLINATION = 51.6321;

  /** Textbook beta angle for a given RAAN, with the Sun where satellite.js puts it. */
  function betaForRaan(raanDeg: number, at: Date): number {
    const { rsun } = sunPos(jday(at));
    const mag = Math.hypot(rsun.x, rsun.y, rsun.z);
    const sunDec = Math.asin(rsun.z / mag);
    const sunRa = Math.atan2(rsun.y, rsun.x);
    return (
      Math.asin(
        Math.cos(sunDec) * Math.sin(raanDeg * DEG - sunRa) * Math.sin(INCLINATION * DEG) +
          Math.sin(sunDec) * Math.cos(INCLINATION * DEG)
      ) / DEG
    );
  }

  /** Nodal regression from Earth's oblateness (J2), degrees per day. */
  function raanDriftDegPerDay(): number {
    const J2 = 1.08263e-3;
    const EARTH_EQUATORIAL_KM = 6378.137;
    const GM = 398600.4418;
    const meanMotionRadS = (15.49933219 * 2 * Math.PI) / 86_400;
    const a = Math.cbrt(GM / meanMotionRadS ** 2);
    const e = 0.0006895;
    const rate =
      (-1.5 * meanMotionRadS * J2 * (EARTH_EQUATORIAL_KM / a) ** 2 * Math.cos(INCLINATION * DEG)) /
      (1 - e * e) ** 2;
    return (rate * 86_400) / DEG;
  }

  it("matches the textbook formula at the element set's epoch", () => {
    const at = new Date(EPOCH_MS);
    const state = propagateFromTle(NORAD_2026, at)!;
    expect(Math.abs(state.betaAngle - betaForRaan(RAAN_AT_EPOCH, at))).toBeLessThan(0.1);
  });

  // Regression: beta used the RAAN printed in the TLE, which is only true at
  // the epoch. A day later the orbit plane has turned about 5 degrees and the
  // reported beta was off by about 3.7 degrees.
  it.each([1, 2, -1.5])("follows the orbit plane as it precesses (%p days from epoch)", (days) => {
    const at = new Date(EPOCH_MS + days * 86_400_000);
    const state = propagateFromTle(NORAD_2026, at)!;
    const precessed = betaForRaan(RAAN_AT_EPOCH + raanDriftDegPerDay() * days, at);
    const frozen = betaForRaan(RAAN_AT_EPOCH, at);

    expect(Math.abs(state.betaAngle - precessed)).toBeLessThan(0.2);
    expect(Math.abs(state.betaAngle - frozen)).toBeGreaterThan(2);
  });
});
