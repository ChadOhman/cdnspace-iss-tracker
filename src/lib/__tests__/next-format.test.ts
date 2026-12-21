/**
 * Tests for the plain-language formatters used by the redesigned dashboard.
 */

import { describe, it, expect } from "@jest/globals";
import { daysBetween, formatCoords, formatDuration, formatPeriod } from "../next-format";

describe("formatCoords", () => {
  it("names the hemisphere instead of using a sign", () => {
    expect(formatCoords(-51.06, 81.04)).toBe("51.1° S, 81.0° E");
    expect(formatCoords(45.5, -113.49)).toBe("45.5° N, 113.5° W");
  });

  it("treats the equator and prime meridian as north and east", () => {
    expect(formatCoords(0, 0)).toBe("0.0° N, 0.0° E");
  });
});

describe("formatDuration", () => {
  it("uses the two most useful units for the size of the wait", () => {
    expect(formatDuration(43)).toBe("43 s");
    expect(formatDuration(463)).toBe("7 m 43 s");
    expect(formatDuration(5 * 3600 + 4 * 60 + 59)).toBe("5 h 04 m");
    expect(formatDuration(2 * 86_400 + 3 * 3600 + 120)).toBe("2 d 3 h");
    expect(formatDuration(40 * 86_400 + 5000)).toBe("40 d");
  });

  it("pads the smaller unit so the text does not jitter as it counts down", () => {
    expect(formatDuration(61)).toBe("1 m 01 s");
    expect(formatDuration(3600)).toBe("1 h 00 m");
  });

  it("reads as zero for a moment that has passed or a bad value", () => {
    expect(formatDuration(0)).toBe("0 s");
    expect(formatDuration(-12)).toBe("0 s");
    expect(formatDuration(Number.NaN)).toBe("0 s");
  });
});

describe("formatPeriod", () => {
  it("keeps an orbital period in minutes and seconds, never hours", () => {
    expect(formatPeriod(92.9)).toBe("92 m 54 s");
    expect(formatPeriod(92)).toBe("92 m 00 s");
  });

  it("carries rounding into the minutes", () => {
    expect(formatPeriod(92.9999)).toBe("93 m 00 s");
  });

  it("shows a dash when the period is unknown", () => {
    expect(formatPeriod(0)).toBe("—");
    expect(formatPeriod(Number.NaN)).toBe("—");
  });
});

describe("daysBetween", () => {
  it("counts whole days", () => {
    const start = Date.UTC(2026, 11, 1, 12, 0, 0);
    expect(daysBetween(start, start + 20 * 86_400_000 + 3_600_000)).toBe(20);
    expect(daysBetween(start, start + 86_399_999)).toBe(0);
  });

  it("never goes negative for a docking dated in the future", () => {
    expect(daysBetween(2_000, 1_000)).toBe(0);
  });
});
