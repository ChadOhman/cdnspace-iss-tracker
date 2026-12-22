import { describe, it, expect } from "@jest/globals";
import { compassPoint, nextScene, parseDisplayConfig } from "../display-config";

describe("parseDisplayConfig", () => {
  it("falls back to the defaults when nothing is given", () => {
    expect(parseDisplayConfig("")).toEqual({
      dwellMs: 20_000,
      scene: null,
      locale: null,
      units: null,
      clock: null,
      coords: null,
    });
  });

  it("reads every setting", () => {
    expect(
      parseDisplayConfig("?lang=FR&units=imperial&clock=local&dwell=45&scene=crew&lat=53.5461&lon=-113.4938")
    ).toEqual({
      dwellMs: 45_000,
      scene: "crew",
      locale: "fr",
      units: "imperial",
      clock: "local",
      coords: { lat: 53.55, lon: -113.49 },
    });
  });

  it("keeps the dwell time within sensible limits", () => {
    expect(parseDisplayConfig("?dwell=1").dwellMs).toBe(5_000);
    expect(parseDisplayConfig("?dwell=99999").dwellMs).toBe(600_000);
    expect(parseDisplayConfig("?dwell=-3").dwellMs).toBe(20_000);
    expect(parseDisplayConfig("?dwell=soon").dwellMs).toBe(20_000);
    expect(parseDisplayConfig("?dwell=").dwellMs).toBe(20_000);
  });

  it("ignores values it does not know", () => {
    const config = parseDisplayConfig("?lang=de&units=furlongs&clock=moon&scene=weather");
    expect(config.locale).toBeNull();
    expect(config.units).toBeNull();
    expect(config.clock).toBeNull();
    expect(config.scene).toBeNull();
  });

  it("needs both a latitude and a longitude, and both in range", () => {
    expect(parseDisplayConfig("?lat=53.5").coords).toBeNull();
    expect(parseDisplayConfig("?lat=&lon=").coords).toBeNull();
    expect(parseDisplayConfig("?lat=91&lon=10").coords).toBeNull();
    expect(parseDisplayConfig("?lat=10&lon=181").coords).toBeNull();
    expect(parseDisplayConfig("?lat=0&lon=0").coords).toEqual({ lat: 0, lon: 0 });
  });
});

describe("nextScene", () => {
  it("goes round the scenes on offer", () => {
    const scenes = ["orbit", "station", "crew", "sky"] as const;
    expect(nextScene(scenes, "orbit")).toBe("station");
    expect(nextScene(scenes, "sky")).toBe("orbit");
  });

  it("starts again from the first when the current scene is no longer on offer", () => {
    expect(nextScene(["orbit", "station", "crew", "sky"], "systems")).toBe("orbit");
  });
});

describe("compassPoint", () => {
  it("names the nearest of eight directions", () => {
    expect(compassPoint(0)).toBe("N");
    expect(compassPoint(44)).toBe("NE");
    expect(compassPoint(90)).toBe("E");
    expect(compassPoint(200)).toBe("S");
    expect(compassPoint(292)).toBe("W");
    expect(compassPoint(293)).toBe("NW");
    expect(compassPoint(350)).toBe("N");
    expect(compassPoint(360)).toBe("N");
    expect(compassPoint(-90)).toBe("W");
  });
});
