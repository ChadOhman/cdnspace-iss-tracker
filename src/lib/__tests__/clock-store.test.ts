/**
 * Tests for the reader's saved clock, UTC or local time.
 */

import { afterEach, beforeEach, describe, it, expect } from "@jest/globals";
import { fakeBrowser, noBrowser } from "../testing/fake-browser";
import {
  CLOCK_FORMATS,
  CLOCK_STORAGE_KEY,
  DEFAULT_CLOCK,
  parseClock,
  readStoredClock,
  storeClock,
  subscribeClock,
} from "../clock-store";
import { parseDisplayConfig } from "../display-config";
import { LOCALE_STORAGE_KEY } from "../locale-store";
import { UNITS_STORAGE_KEY } from "../units-store";

describe("parseClock", () => {
  it("accepts each of the choices", () => {
    expect(CLOCK_FORMATS).toEqual(["utc", "local"]);
    for (const clock of CLOCK_FORMATS) expect(parseClock(clock)).toBe(clock);
  });

  it("falls back to UTC for anything else", () => {
    expect(DEFAULT_CLOCK).toBe("utc");
    for (const raw of [null, undefined, "", "UTC", "Local", "gmt", "America/Edmonton"]) {
      expect(parseClock(raw)).toBe("utc");
    }
  });

  it("offers the same choices as the wall display's address", () => {
    for (const clock of CLOCK_FORMATS) {
      expect(parseDisplayConfig(`?clock=${clock}`).clock).toBe(clock);
    }
  });
});

describe("the saved clock", () => {
  let unsubscribe: () => void = () => {};

  beforeEach(noBrowser);

  afterEach(() => {
    // A change from "another tab" clears the choice held in memory between tests.
    const browser = fakeBrowser();
    const stop = subscribeClock(() => {});
    browser.changedElsewhere(CLOCK_STORAGE_KEY, DEFAULT_CLOCK);
    stop();
    unsubscribe();
    unsubscribe = () => {};
    noBrowser();
  });

  it("is UTC on the server, where there is no browser", () => {
    expect(readStoredClock()).toBe("utc");
    expect(() => storeClock("local")).not.toThrow();
    expect(readStoredClock()).toBe("utc");
  });

  it("is UTC on a first visit", () => {
    fakeBrowser();
    expect(readStoredClock()).toBe("utc");
  });

  it("is read back on the next visit", () => {
    const browser = fakeBrowser();
    browser.items.set(CLOCK_STORAGE_KEY, "local");
    expect(readStoredClock()).toBe("local");
  });

  it("saves a choice and tells the page", () => {
    const browser = fakeBrowser();
    let told = 0;
    unsubscribe = subscribeClock(() => {
      told += 1;
    });
    storeClock("local");
    expect(browser.items.get(CLOCK_STORAGE_KEY)).toBe("local");
    expect(readStoredClock()).toBe("local");
    expect(told).toBe(1);
  });

  it("still changes where storage is blocked", () => {
    fakeBrowser({ blocked: true });
    expect(() => storeClock("local")).not.toThrow();
    expect(readStoredClock()).toBe("local");
  });

  it("follows a change made in another tab", () => {
    const browser = fakeBrowser();
    storeClock("local");
    unsubscribe = subscribeClock(() => {});
    browser.changedElsewhere(CLOCK_STORAGE_KEY, "utc");
    expect(readStoredClock()).toBe("utc");
  });

  it("is kept apart from the language and the units", () => {
    const browser = fakeBrowser();
    expect(new Set([CLOCK_STORAGE_KEY, LOCALE_STORAGE_KEY, UNITS_STORAGE_KEY]).size).toBe(3);
    let told = 0;
    unsubscribe = subscribeClock(() => {
      told += 1;
    });
    storeClock("local");
    browser.changedElsewhere(UNITS_STORAGE_KEY, "imperial");
    browser.changedElsewhere(LOCALE_STORAGE_KEY, "fr");
    expect(readStoredClock()).toBe("local");
    expect(told).toBe(1);
  });
});
