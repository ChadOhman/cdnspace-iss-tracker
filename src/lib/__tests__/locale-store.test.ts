/**
 * Tests for the reader's saved language.
 */

import { afterEach, beforeEach, describe, it, expect } from "@jest/globals";
import { TRANSLATIONS } from "../i18n";
import {
  DEFAULT_LOCALE,
  LOCALES,
  LOCALE_STORAGE_KEY,
  parseLocale,
  readStoredLocale,
  storeLocale,
  subscribeLocale,
} from "../locale-store";

type Listener = (event: { key: string | null }) => void;

/** A stand-in for the browser: storage that can be made to fail, and events. */
function fakeBrowser({ blocked = false }: { blocked?: boolean } = {}) {
  const items = new Map<string, string>();
  const listeners = new Map<string, Set<Listener>>();
  const browser = {
    items,
    localStorage: {
      getItem: (key: string) => {
        if (blocked) throw new Error("storage is blocked");
        return items.get(key) ?? null;
      },
      setItem: (key: string, value: string) => {
        if (blocked) throw new Error("storage is blocked");
        items.set(key, value);
      },
    },
    addEventListener: (type: string, listener: Listener) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(listener);
    },
    removeEventListener: (type: string, listener: Listener) => {
      listeners.get(type)?.delete(listener);
    },
    dispatchEvent: (event: { type: string }) => {
      for (const listener of listeners.get(event.type) ?? []) listener({ key: null });
      return true;
    },
    /** What another tab saving a value looks like from this one. */
    changedElsewhere: (key: string, value: string) => {
      items.set(key, value);
      for (const listener of listeners.get("storage") ?? []) listener({ key });
    },
    listenerCount: () => [...listeners.values()].reduce((sum, set) => sum + set.size, 0),
  };
  (globalThis as { window?: unknown }).window = browser;
  return browser;
}

describe("parseLocale", () => {
  it("accepts each language the site offers", () => {
    expect([...LOCALES].sort()).toEqual(Object.keys(TRANSLATIONS).sort());
    for (const locale of LOCALES) expect(parseLocale(locale)).toBe(locale);
  });

  it("falls back to the default for anything else", () => {
    for (const raw of [null, undefined, "", "de", "FR", "fr-CA", "true"]) {
      expect(parseLocale(raw)).toBe(DEFAULT_LOCALE);
    }
  });
});

describe("the saved language", () => {
  let unsubscribe: () => void = () => {};

  beforeEach(() => {
    delete (globalThis as { window?: unknown }).window;
  });

  afterEach(() => {
    // A change from "another tab" clears the choice held in memory between tests.
    const browser = fakeBrowser();
    const stop = subscribeLocale(() => {});
    browser.changedElsewhere(LOCALE_STORAGE_KEY, DEFAULT_LOCALE);
    stop();
    unsubscribe();
    unsubscribe = () => {};
    delete (globalThis as { window?: unknown }).window;
  });

  it("is the default on the server, where there is no browser", () => {
    expect(readStoredLocale()).toBe(DEFAULT_LOCALE);
    expect(() => storeLocale("fr")).not.toThrow();
    expect(readStoredLocale()).toBe(DEFAULT_LOCALE);
  });

  it("is the default on a first visit", () => {
    fakeBrowser();
    expect(readStoredLocale()).toBe(DEFAULT_LOCALE);
  });

  it("is read back on the next visit", () => {
    const browser = fakeBrowser();
    browser.items.set(LOCALE_STORAGE_KEY, "fr");
    expect(readStoredLocale()).toBe("fr");
  });

  it("saves a choice and tells the page", () => {
    const browser = fakeBrowser();
    let told = 0;
    unsubscribe = subscribeLocale(() => {
      told += 1;
    });
    storeLocale("fr");
    expect(browser.items.get(LOCALE_STORAGE_KEY)).toBe("fr");
    expect(readStoredLocale()).toBe("fr");
    expect(told).toBe(1);
  });

  it("still changes the language where storage is blocked", () => {
    fakeBrowser({ blocked: true });
    expect(readStoredLocale()).toBe(DEFAULT_LOCALE);
    expect(() => storeLocale("fr")).not.toThrow();
    expect(readStoredLocale()).toBe("fr");
  });

  it("follows a change made in another tab", () => {
    const browser = fakeBrowser();
    let told = 0;
    unsubscribe = subscribeLocale(() => {
      told += 1;
    });
    storeLocale("fr");
    browser.changedElsewhere(LOCALE_STORAGE_KEY, "en");
    expect(readStoredLocale()).toBe("en");
    expect(told).toBe(2);
  });

  it("ignores other settings changing in another tab", () => {
    const browser = fakeBrowser();
    let told = 0;
    unsubscribe = subscribeLocale(() => {
      told += 1;
    });
    storeLocale("fr");
    browser.changedElsewhere("passPredictor.minElev", "5");
    expect(readStoredLocale()).toBe("fr");
    expect(told).toBe(1);
  });

  it("ignores a stored value that is not a language", () => {
    const browser = fakeBrowser();
    browser.items.set(LOCALE_STORAGE_KEY, "klingon");
    expect(readStoredLocale()).toBe(DEFAULT_LOCALE);
  });

  it("stops listening when asked", () => {
    const browser = fakeBrowser();
    const stop = subscribeLocale(() => {});
    expect(browser.listenerCount()).toBe(2);
    stop();
    expect(browser.listenerCount()).toBe(0);
  });
});
