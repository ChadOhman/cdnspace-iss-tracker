/**
 * Tests for the reader's saved units, and for the shared store behind every
 * saved choice.
 */

import { afterEach, beforeEach, describe, it, expect } from "@jest/globals";
import { fakeBrowser, noBrowser } from "../testing/fake-browser";
import { createStoredChoice } from "../stored-choice";
import { LOCALE_STORAGE_KEY } from "../locale-store";
import {
  DEFAULT_UNITS,
  UNITS_STORAGE_KEY,
  UNIT_SYSTEMS,
  parseUnits,
  readStoredUnits,
  storeUnits,
  subscribeUnits,
} from "../units-store";

describe("parseUnits", () => {
  it("accepts each of the choices", () => {
    expect(UNIT_SYSTEMS).toEqual(["metric", "imperial"]);
    for (const units of UNIT_SYSTEMS) expect(parseUnits(units)).toBe(units);
  });

  it("falls back to metric for anything else", () => {
    expect(DEFAULT_UNITS).toBe("metric");
    for (const raw of [null, undefined, "", "Imperial", "us", "km", "true"]) {
      expect(parseUnits(raw)).toBe("metric");
    }
  });
});

describe("the saved units", () => {
  let unsubscribe: () => void = () => {};

  beforeEach(noBrowser);

  afterEach(() => {
    // A change from "another tab" clears the choice held in memory between tests.
    const browser = fakeBrowser();
    const stop = subscribeUnits(() => {});
    browser.changedElsewhere(UNITS_STORAGE_KEY, DEFAULT_UNITS);
    stop();
    unsubscribe();
    unsubscribe = () => {};
    noBrowser();
  });

  it("are metric on the server, where there is no browser", () => {
    expect(readStoredUnits()).toBe("metric");
    expect(() => storeUnits("imperial")).not.toThrow();
    expect(readStoredUnits()).toBe("metric");
  });

  it("are metric on a first visit", () => {
    fakeBrowser();
    expect(readStoredUnits()).toBe("metric");
  });

  it("are read back on the next visit", () => {
    const browser = fakeBrowser();
    browser.items.set(UNITS_STORAGE_KEY, "imperial");
    expect(readStoredUnits()).toBe("imperial");
  });

  it("save a choice and tell the page", () => {
    const browser = fakeBrowser();
    let told = 0;
    unsubscribe = subscribeUnits(() => {
      told += 1;
    });
    storeUnits("imperial");
    expect(browser.items.get(UNITS_STORAGE_KEY)).toBe("imperial");
    expect(readStoredUnits()).toBe("imperial");
    expect(told).toBe(1);
  });

  it("still change where storage is blocked", () => {
    fakeBrowser({ blocked: true });
    expect(readStoredUnits()).toBe("metric");
    expect(() => storeUnits("imperial")).not.toThrow();
    expect(readStoredUnits()).toBe("imperial");
  });

  it("follow a change made in another tab", () => {
    const browser = fakeBrowser();
    storeUnits("imperial");
    unsubscribe = subscribeUnits(() => {});
    browser.changedElsewhere(UNITS_STORAGE_KEY, "metric");
    expect(readStoredUnits()).toBe("metric");
  });

  it("are kept apart from the language", () => {
    const browser = fakeBrowser();
    expect(UNITS_STORAGE_KEY).not.toBe(LOCALE_STORAGE_KEY);
    let told = 0;
    unsubscribe = subscribeUnits(() => {
      told += 1;
    });
    storeUnits("imperial");
    browser.changedElsewhere(LOCALE_STORAGE_KEY, "fr");
    expect(readStoredUnits()).toBe("imperial");
    expect(told).toBe(1);
  });
});

describe("createStoredChoice", () => {
  beforeEach(noBrowser);
  afterEach(noBrowser);

  it("keeps two choices separate, each with its own memory and its own listeners", () => {
    const browser = fakeBrowser();
    const colour = createStoredChoice({ key: "test.colour", cookie: "test_colour", values: ["red", "blue"] as const, fallback: "red" });
    const size = createStoredChoice({ key: "test.size", cookie: "test_size", values: ["small", "large"] as const, fallback: "small" });
    let colourTold = 0;
    let sizeTold = 0;
    const stopColour = colour.subscribe(() => {
      colourTold += 1;
    });
    const stopSize = size.subscribe(() => {
      sizeTold += 1;
    });

    colour.store("blue");

    expect(colour.read()).toBe("blue");
    expect(size.read()).toBe("small");
    expect(browser.items.get("test.colour")).toBe("blue");
    expect(browser.items.has("test.size")).toBe(false);
    expect([...browser.cookies]).toEqual([["test_colour", "blue"]]);
    expect([colourTold, sizeTold]).toEqual([1, 0]);
    stopColour();
    stopSize();
  });

  it("re-reads everything when storage is cleared in another tab", () => {
    const browser = fakeBrowser();
    const colour = createStoredChoice({ key: "test.colour", cookie: "test_colour", values: ["red", "blue"] as const, fallback: "red" });
    let told = 0;
    const stop = colour.subscribe(() => {
      told += 1;
    });
    colour.store("blue");
    browser.items.clear();
    browser.cookies.clear();
    // The browser reports a cleared storage with no key.
    browser.dispatchEvent({ type: "storage" });
    expect(colour.read()).toBe("red");
    expect(told).toBe(2);
    stop();
  });
});
