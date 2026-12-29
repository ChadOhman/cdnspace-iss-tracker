/**
 * Tests for the observing place the ground track page keeps in the browser.
 */

import { afterEach, beforeEach, describe, it, expect } from "@jest/globals";
import {
  ALT_UNIT_STORAGE_KEY,
  OBSERVER_STORAGE_KEY,
  altitudeText,
  altitudeToMetres,
  parseAltUnit,
  parseObserver,
  readStoredAltUnit,
  readStoredObserver,
  storeAltUnit,
  storeObserver,
  subscribeObserver,
} from "../observer-location";

/** A stand-in for the browser: storage that can be made to refuse, and events. */
function fakeBrowser() {
  const items = new Map<string, string>();
  const state = { refuseWrites: false, refuseReads: false };
  const localStorage = {
    getItem(key: string) {
      if (state.refuseReads) throw new Error("blocked");
      return items.has(key) ? (items.get(key) as string) : null;
    },
    setItem(key: string, value: string) {
      if (state.refuseWrites) throw new Error("full");
      items.set(key, value);
    },
  };
  const target = new EventTarget();
  const win = {
    localStorage,
    addEventListener: target.addEventListener.bind(target),
    removeEventListener: target.removeEventListener.bind(target),
    dispatchEvent: target.dispatchEvent.bind(target),
  };
  return { win, items, state };
}

const globals = globalThis as { window?: unknown };

describe("parseObserver", () => {
  it("reads a saved place, with or without a height", () => {
    expect(parseObserver('{"lat":-34.6,"lon":-58.38}')).toEqual({ lat: -34.6, lon: -58.38 });
    expect(parseObserver('{"lat":45.42,"lon":-75.7,"altitudeM":70}')).toEqual({ lat: 45.42, lon: -75.7, altitudeM: 70 });
  });

  it("drops a height that is not a number", () => {
    expect(parseObserver('{"lat":45.42,"lon":-75.7,"altitudeM":"70"}')).toEqual({ lat: 45.42, lon: -75.7 });
    expect(parseObserver('{"lat":45.42,"lon":-75.7,"altitudeM":null}')).toEqual({ lat: 45.42, lon: -75.7 });
  });

  it("is no place for anything else", () => {
    for (const raw of [
      null,
      undefined,
      "",
      "not json",
      "null",
      "42",
      "[]",
      '{"lat":45.42}',
      '{"lat":"45.42","lon":"-75.7"}',
      '{"lat":91,"lon":0}',
      '{"lat":0,"lon":181}',
      '{"lat":null,"lon":0}',
    ]) {
      expect(parseObserver(raw)).toBeNull();
    }
  });
});

describe("parseAltUnit", () => {
  it("is feet only when feet was saved", () => {
    expect(parseAltUnit("ft")).toBe("ft");
    for (const raw of [null, undefined, "", "m", "feet", "FT"]) {
      expect(parseAltUnit(raw)).toBe("m");
    }
  });
});

describe("altitude in the box", () => {
  it("shows whole metres or whole feet", () => {
    expect(altitudeText(700.4, "m")).toBe("700");
    expect(altitudeText(701.04, "ft")).toBe("2300");
  });

  it("gives back the same text after a round trip through metres", () => {
    for (const typed of [0, 1, 700, 2300, 12345]) {
      expect(altitudeText(altitudeToMetres(typed, "ft"), "ft")).toBe(String(typed));
      expect(altitudeText(altitudeToMetres(typed, "m"), "m")).toBe(String(typed));
    }
  });
});

describe("with no browser", () => {
  it("has no place and the default unit, and saving does nothing", () => {
    expect(readStoredObserver()).toBeNull();
    expect(readStoredAltUnit()).toBe("m");
    storeObserver({ lat: 1, lon: 2 });
    storeAltUnit("ft");
    expect(readStoredObserver()).toBeNull();
    expect(readStoredAltUnit()).toBe("m");
    const stop = subscribeObserver(() => {});
    stop();
  });
});

describe("in a browser", () => {
  let browser: ReturnType<typeof fakeBrowser>;

  beforeEach(() => {
    browser = fakeBrowser();
    globals.window = browser.win;
  });

  afterEach(() => {
    delete globals.window;
  });

  it("reads the place a visitor saved earlier", () => {
    browser.items.set(OBSERVER_STORAGE_KEY, '{"lat":-34.6,"lon":-58.38,"altitudeM":25}');
    browser.items.set(ALT_UNIT_STORAGE_KEY, "ft");
    expect(readStoredObserver()).toEqual({ lat: -34.6, lon: -58.38, altitudeM: 25 });
    expect(readStoredAltUnit()).toBe("ft");
  });

  it("gives back the same object until the saved place changes", () => {
    browser.items.set(OBSERVER_STORAGE_KEY, '{"lat":10,"lon":20}');
    const first = readStoredObserver();
    expect(readStoredObserver()).toBe(first);
    storeObserver({ lat: 11, lon: 20 });
    const second = readStoredObserver();
    expect(second).toEqual({ lat: 11, lon: 20 });
    expect(second).not.toBe(first);
    expect(readStoredObserver()).toBe(second);
  });

  it("saves under the keys the page has always used", () => {
    storeObserver({ lat: 45.42, lon: -75.7, altitudeM: 70 });
    storeAltUnit("ft");
    expect(JSON.parse(browser.items.get(OBSERVER_STORAGE_KEY) as string)).toEqual({ lat: 45.42, lon: -75.7, altitudeM: 70 });
    expect(browser.items.get(ALT_UNIT_STORAGE_KEY)).toBe("ft");
    expect(OBSERVER_STORAGE_KEY).toBe("iss-observer-loc");
    expect(ALT_UNIT_STORAGE_KEY).toBe("iss-observer-alt-unit");
  });

  it("tells subscribers about a change on this page or in another tab", () => {
    let calls = 0;
    const stop = subscribeObserver(() => { calls += 1; });
    storeObserver({ lat: 1, lon: 2 });
    expect(calls).toBe(1);
    storeAltUnit("ft");
    expect(calls).toBe(2);
    browser.win.dispatchEvent(new Event("storage"));
    expect(calls).toBe(3);
    stop();
    storeObserver({ lat: 3, lon: 4 });
    expect(calls).toBe(3);
  });

  it("still applies a place that storage refused to keep", () => {
    browser.state.refuseWrites = true;
    storeObserver({ lat: 5, lon: 6 });
    storeAltUnit("ft");
    expect(browser.items.size).toBe(0);
    expect(readStoredObserver()).toEqual({ lat: 5, lon: 6 });
    expect(readStoredAltUnit()).toBe("ft");

    // Once storage accepts a save again, storage is the source.
    browser.state.refuseWrites = false;
    storeObserver({ lat: 7, lon: 8 });
    storeAltUnit("m");
    expect(readStoredObserver()).toEqual({ lat: 7, lon: 8 });
    expect(readStoredAltUnit()).toBe("m");
    expect(browser.items.get(ALT_UNIT_STORAGE_KEY)).toBe("m");
  });

  it("has no place when storage cannot be read", () => {
    browser.state.refuseReads = true;
    expect(readStoredObserver()).toBeNull();
    expect(readStoredAltUnit()).toBe("m");
  });
});
