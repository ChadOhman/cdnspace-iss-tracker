import { describe, expect, it } from "@jest/globals";
import { TRANSLATIONS, type Locale } from "../i18n";
import {
  PRIVACY_CHECKED_ON,
  PRIVACY_COOKIES,
  PRIVACY_OTHER_KEYS,
  PRIVACY_STORAGE_KEYS,
  formatCheckedDate,
} from "../privacy-note";
import { PREFERENCE_COOKIES } from "../server-preferences";

const locales = Object.keys(TRANSLATIONS) as Locale[];

function wording(locale: Locale, key: string): string | undefined {
  const [section, field] = key.split(".");
  return TRANSLATIONS[locale]?.[section]?.[field];
}

describe("the privacy page", () => {
  it("has a line for every cookie the site can set, and for no other", () => {
    expect(PRIVACY_COOKIES.map((cookie) => cookie.name).sort()).toEqual([...PREFERENCE_COOKIES].sort());
  });

  it("has wording in each language for every line it lists", () => {
    const keys = [...PRIVACY_COOKIES.map((cookie) => cookie.key), ...PRIVACY_STORAGE_KEYS, ...PRIVACY_OTHER_KEYS];
    for (const locale of locales) {
      for (const key of keys) {
        expect(wording(locale, key)).toBeTruthy();
      }
    }
  });

  it("has the same fields in French as in English, each one translated", () => {
    const english = TRANSLATIONS.en.privacy;
    const french = TRANSLATIONS.fr.privacy;
    expect(Object.keys(french).sort()).toEqual(Object.keys(english).sort());
    // Two words are the same in both languages.
    const shared = new Set(["contactTitle"]);
    for (const field of Object.keys(english)) {
      expect(french[field]).toBeTruthy();
      if (!shared.has(field)) expect(french[field]).not.toBe(english[field]);
    }
  });

  it("names each cookie's own line by what the cookie holds", () => {
    const byName = Object.fromEntries(PRIVACY_COOKIES.map((cookie) => [cookie.name, cookie.key]));
    expect(byName.pref_locale).toBe("privacy.cookieLocale");
    expect(byName.pref_units).toBe("privacy.cookieUnits");
    expect(byName.pref_clock).toBe("privacy.cookieClock");
    expect(byName.pref_zone).toBe("privacy.cookieZone");
  });

  it("keeps the date placeholder in the checked line of each language", () => {
    for (const locale of locales) {
      expect(wording(locale, "privacy.checked")).toContain("{date}");
    }
  });

  it("writes the checked date out in the reader's language", () => {
    expect(PRIVACY_CHECKED_ON).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(formatCheckedDate("en", "2026-12-22")).toBe("December 22, 2026");
    expect(formatCheckedDate("fr", "2026-12-22")).toBe("22 décembre 2026");
  });
});
