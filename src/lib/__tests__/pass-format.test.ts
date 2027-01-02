import { describe, it, expect } from "@jest/globals";
import {
  compassPoint,
  formatAzimuth,
  formatSpan,
  passCountdown,
  passPhase,
  visibilityLine,
  visibilityWords,
} from "../pass-format";

describe("visibilityWords and visibilityLine", () => {
  it("says yes plainly, with no reason", () => {
    expect(visibilityWords("visible")).toEqual({ seen: "yes", headline: "Visible by eye", reason: null });
    expect(visibilityLine("visible")).toBe("Visible by eye");
  });

  it("gives the reason with a maybe or a no", () => {
    expect(visibilityWords("twilight").seen).toBe("maybe");
    expect(visibilityLine("twilight")).toBe("May be visible · twilight");
    expect(visibilityWords("daylight").seen).toBe("no");
    expect(visibilityLine("daylight")).toBe("Not visible by eye · daylight");
    expect(visibilityWords("shadow").seen).toBe("no");
    expect(visibilityLine("shadow")).toBe("Not visible by eye · Earth's shadow");
  });
});

describe("compassPoint", () => {
  it("names the nearest of sixteen points", () => {
    expect(compassPoint(0)).toBe("N");
    expect(compassPoint(90)).toBe("E");
    expect(compassPoint(227)).toBe("SW");
    expect(compassPoint(258)).toBe("WSW");
    expect(compassPoint(102)).toBe("ESE");
  });

  it("wraps north at both ends of the circle", () => {
    expect(compassPoint(359)).toBe("N");
    expect(compassPoint(360)).toBe("N");
    expect(compassPoint(-10)).toBe("N");
  });
});

describe("formatAzimuth", () => {
  it("gives degrees and the point", () => {
    expect(formatAzimuth(226.6)).toBe("227° SW");
    expect(formatAzimuth(163)).toBe("163° SSE");
  });
});

describe("formatSpan", () => {
  it("uses the two largest units that matter", () => {
    expect(formatSpan(45_000)).toBe("45s");
    expect(formatSpan(12 * 60_000 + 5_000)).toBe("12m 05s");
    expect(formatSpan(3 * 3_600_000 + 12 * 60_000 + 40_000)).toBe("3h 12m");
    expect(formatSpan(2 * 86_400_000 + 3 * 3_600_000)).toBe("2d 3h");
  });

  it("never counts below zero", () => {
    expect(formatSpan(-5_000)).toBe("0s");
  });
});

describe("passPhase and passCountdown", () => {
  const rise = 1_000_000;
  const set = rise + 4 * 60_000;

  it("counts down to the start", () => {
    expect(passPhase(rise - 90_000, rise, set)).toBe("upcoming");
    expect(passCountdown(rise - 90_000, rise, set)).toBe("Starts in 1m 30s");
  });

  it("counts down to the end while the pass is under way", () => {
    expect(passPhase(rise, rise, set)).toBe("underway");
    expect(passCountdown(rise + 60_000, rise, set)).toBe("Under way, 3m 00s left");
    expect(passPhase(set, rise, set)).toBe("underway");
  });

  it("says when the pass is over", () => {
    expect(passPhase(set + 1, rise, set)).toBe("ended");
    expect(passCountdown(set + 1, rise, set)).toBe("This pass has ended");
  });
});
