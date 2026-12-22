/**
 * Tests for the cookies that carry the reader's saved choices to the server,
 * so the first page it sends is already in their language, units and clock.
 */

import { afterEach, beforeEach, describe, it, expect } from "@jest/globals";
import { fakeBrowser, noBrowser } from "../testing/fake-browser";
import { COOKIE_MAX_AGE_SECONDS, cookieString, decodeCookieValue, expiredCookieString, readCookie } from "../cookie-text";
import { CLOCK_COOKIE } from "../clock-store";
import { LOCALE_COOKIE } from "../locale-store";
import { PREFERENCE_COOKIES, preferencesFromCookies } from "../server-preferences";
import { createStoredChoice } from "../stored-choice";
import { ZONE_COOKIE, browserZone, forgetZone, parseZone, rememberZone, zoneLabel } from "../time-zone";
import { UNITS_COOKIE } from "../units-store";

const cookiesOf = (jar: Record<string, string>) => (name: string) => jar[name];

/** A choice of its own for each test, so nothing chosen in one test is held over. */
let serial = 0;
function newChoice() {
  serial += 1;
  return createStoredChoice({
    key: `test.colour.${serial}`,
    cookie: "test_colour",
    values: ["red", "blue"] as const,
    fallback: "red",
  });
}
const storageKey = () => `test.colour.${serial}`;

describe("cookieString", () => {
  it("saves a value for the whole site for a year", () => {
    expect(cookieString("pref_units", "imperial", { secure: true })).toBe(
      `pref_units=imperial; Path=/; Max-Age=${COOKIE_MAX_AGE_SECONDS}; SameSite=Lax; Secure`
    );
    expect(COOKIE_MAX_AGE_SECONDS).toBe(31_536_000);
  });

  it("leaves Secure off on a plain http page, where the browser would refuse it", () => {
    expect(cookieString("pref_units", "metric", { secure: false })).toBe(
      `pref_units=metric; Path=/; Max-Age=${COOKIE_MAX_AGE_SECONDS}; SameSite=Lax`
    );
  });

  it("encodes a value that could not otherwise sit in a cookie", () => {
    const text = cookieString("pref_zone", "America/Argentina/Buenos_Aires", { secure: true });
    expect(text.startsWith("pref_zone=America%2FArgentina%2FBuenos_Aires; ")).toBe(true);
  });
});

describe("expiredCookieString", () => {
  it("removes a cookie on the same path it was saved on", () => {
    expect(expiredCookieString("pref_zone", { secure: true })).toBe(
      "pref_zone=; Path=/; Max-Age=0; SameSite=Lax; Secure"
    );
    expect(expiredCookieString("pref_zone", { secure: false })).toBe("pref_zone=; Path=/; Max-Age=0; SameSite=Lax");
  });
});

describe("readCookie", () => {
  const cookies = "theme=dark; pref_locale=fr; xpref_units=imperial; pref_zone=America%2FEdmonton";

  it("finds one cookie among several and decodes it", () => {
    expect(readCookie(cookies, "pref_locale")).toBe("fr");
    expect(readCookie(cookies, "theme")).toBe("dark");
    expect(readCookie(cookies, "pref_zone")).toBe("America/Edmonton");
  });

  it("matches the whole name only", () => {
    expect(readCookie(cookies, "pref_units")).toBeNull();
    expect(readCookie(cookies, "locale")).toBeNull();
  });

  it("gives null when there are no cookies", () => {
    for (const none of [null, undefined, ""]) expect(readCookie(none, "pref_locale")).toBeNull();
  });

  it("returns a value that cannot be decoded as it is", () => {
    expect(decodeCookieValue("100%")).toBe("100%");
    expect(readCookie("pref_locale=%E0%A4%A", "pref_locale")).toBe("%E0%A4%A");
  });
});

describe("a choice and its cookie", () => {
  beforeEach(noBrowser);
  afterEach(noBrowser);

  it("sets no cookie until the reader makes a choice", () => {
    const browser = fakeBrowser();
    const colour = newChoice();
    const stop = colour.subscribe(() => {});
    expect(colour.read()).toBe("red");
    expect(browser.cookieWrites).toEqual([]);
    stop();
  });

  it("writes the cookie when the reader chooses", () => {
    const browser = fakeBrowser();
    const colour = newChoice();
    colour.store("blue");
    expect(browser.cookies.get("test_colour")).toBe("blue");
    expect(browser.cookieWrites).toEqual([
      `test_colour=blue; Path=/; Max-Age=${COOKIE_MAX_AGE_SECONDS}; SameSite=Lax; Secure`,
    ]);
  });

  it("does not ask for Secure on a plain http page", () => {
    const browser = fakeBrowser({ protocol: "http:" });
    newChoice().store("blue");
    expect(browser.cookieWrites[0].includes("Secure")).toBe(false);
  });

  it("does not write the cookie again when it already says the same", () => {
    const browser = fakeBrowser();
    const colour = newChoice();
    colour.store("blue");
    colour.store("blue");
    const stop = colour.subscribe(() => {});
    expect(browser.cookieWrites).toHaveLength(1);
    stop();
  });

  it("gives a choice made before cookies were used its cookie on the next visit", () => {
    const browser = fakeBrowser();
    const colour = newChoice();
    browser.items.set(storageKey(), "blue");
    const stop = colour.subscribe(() => {});
    expect(browser.cookies.get("test_colour")).toBe("blue");
    stop();
  });

  it("puts the cookie back in step when it says something else than the browser's storage", () => {
    const browser = fakeBrowser();
    const colour = newChoice();
    browser.items.set(storageKey(), "blue");
    browser.cookies.set("test_colour", "red");
    const stop = colour.subscribe(() => {});
    expect(colour.read()).toBe("blue");
    expect(browser.cookies.get("test_colour")).toBe("blue");
    stop();
  });

  it("remembers through the cookie where storage is blocked", () => {
    fakeBrowser({ blocked: true }).cookies.set("test_colour", "blue");
    expect(newChoice().read()).toBe("blue");
  });

  it("reads the cookie where storage has been cleared", () => {
    const browser = fakeBrowser();
    browser.cookies.set("test_colour", "blue");
    expect(newChoice().read()).toBe("blue");
  });

  it("ignores a cookie that is not one of the choices", () => {
    const browser = fakeBrowser();
    browser.cookies.set("test_colour", "green");
    expect(newChoice().read()).toBe("red");
  });

  it("still changes for this page where storage and cookies are both blocked", () => {
    fakeBrowser({ blocked: true, cookiesBlocked: true });
    const colour = newChoice();
    expect(colour.read()).toBe("red");
    expect(() => colour.store("blue")).not.toThrow();
    expect(colour.read()).toBe("blue");
  });
});

describe("preferencesFromCookies", () => {
  it("gives the defaults when the reader has no cookies", () => {
    expect(preferencesFromCookies(cookiesOf({}))).toEqual({
      locale: "en",
      units: "metric",
      clock: "utc",
      zone: null,
    });
  });

  it("reads each choice from its own cookie", () => {
    expect(
      preferencesFromCookies(
        cookiesOf({
          [LOCALE_COOKIE]: "fr",
          [UNITS_COOKIE]: "imperial",
          [CLOCK_COOKIE]: "local",
          [ZONE_COOKIE]: "America/Edmonton",
        })
      )
    ).toEqual({ locale: "fr", units: "imperial", clock: "local", zone: "America/Edmonton" });
  });

  it("gives the default for any cookie that is not one of the choices", () => {
    expect(
      preferencesFromCookies(
        cookiesOf({
          [LOCALE_COOKIE]: "<script>",
          [UNITS_COOKIE]: "furlongs",
          [CLOCK_COOKIE]: "",
          [ZONE_COOKIE]: "../../etc/passwd",
        })
      )
    ).toEqual({ locale: "en", units: "metric", clock: "utc", zone: null });
  });

  it("lists every cookie the site sets, each under its own name", () => {
    expect([...PREFERENCE_COOKIES].sort()).toEqual(["pref_clock", "pref_locale", "pref_units", "pref_zone"]);
  });
});

describe("the time zone label", () => {
  beforeEach(noBrowser);
  afterEach(noBrowser);

  it("accepts zone names in the shape browsers give them", () => {
    for (const zone of ["America/Edmonton", "America/Argentina/Buenos_Aires", "UTC", "Etc/GMT+6", "Asia/Ho_Chi_Minh"]) {
      expect(parseZone(zone)).toBe(zone);
    }
  });

  it("decodes a zone as the server receives it", () => {
    expect(parseZone("America%2FRankin_Inlet")).toBe("America/Rankin_Inlet");
  });

  it("gives null for anything that is not shaped like a zone name", () => {
    for (const raw of [null, undefined, "", "<b>", "America/Edmonton<script>", "a/b/c/d", "../x", "/Edmonton", "x".repeat(65), "Mountain Time"]) {
      expect(parseZone(raw)).toBeNull();
    }
  });

  it("labels a zone by its place name", () => {
    expect(zoneLabel("America/Edmonton")).toBe("Edmonton");
    expect(zoneLabel("America/Rankin_Inlet")).toBe("Rankin Inlet");
    expect(zoneLabel("America/Argentina/Buenos_Aires")).toBe("Buenos Aires");
    expect(zoneLabel("UTC")).toBe("UTC");
  });

  it("says Local when the zone is not known", () => {
    expect(zoneLabel(null)).toBe("Local");
    expect(zoneLabel(undefined)).toBe("Local");
  });

  it("knows no zone and writes no cookie on the server", () => {
    expect(browserZone()).toBeNull();
    expect(() => rememberZone()).not.toThrow();
  });

  it("keeps the browser's zone in its cookie, once", () => {
    const browser = fakeBrowser();
    const zone = browserZone();
    expect(zone).toBe(Intl.DateTimeFormat().resolvedOptions().timeZone);
    rememberZone();
    rememberZone();
    expect(browser.cookieWrites).toHaveLength(1);
    expect(readCookie(browser.document.cookie, ZONE_COOKIE)).toBe(zone);
  });

  it("does not throw where cookies are blocked", () => {
    fakeBrowser({ cookiesBlocked: true });
    expect(() => rememberZone()).not.toThrow();
    expect(() => forgetZone()).not.toThrow();
  });

  it("removes the zone cookie for a reader back on UTC", () => {
    const browser = fakeBrowser();
    rememberZone();
    expect(browser.cookies.has(ZONE_COOKIE)).toBe(true);
    forgetZone();
    expect(browser.cookies.has(ZONE_COOKIE)).toBe(false);
    expect(browser.cookieWrites[1]).toBe(`${ZONE_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax; Secure`);
  });

  it("removes a zone cookie left by an earlier version, and leaves the other cookies alone", () => {
    const browser = fakeBrowser();
    browser.cookies.set(ZONE_COOKIE, "America%2FRankin_Inlet");
    browser.cookies.set(CLOCK_COOKIE, "utc");
    browser.cookies.set(LOCALE_COOKIE, "fr");
    forgetZone();
    expect([...browser.cookies.keys()].sort()).toEqual([CLOCK_COOKIE, LOCALE_COOKIE]);
  });

  it("writes nothing when there is no zone cookie to remove", () => {
    const browser = fakeBrowser();
    forgetZone();
    forgetZone();
    expect(browser.cookieWrites).toEqual([]);
  });

  it("does nothing on the server", () => {
    expect(() => forgetZone()).not.toThrow();
  });
});
