/**
 * Tests for the plain-language formatters used by the redesigned dashboard.
 */

import { describe, it, expect } from "@jest/globals";
import {
  daysBetween,
  formatCoords,
  formatDuration,
  formatPeriod,
  isStreamDelayed,
  kpLabelText,
  radiationRiskText,
  STREAM_DELAY_MS,
} from "../next-format";
import { PAGE_LANGUAGE, TRANSLATIONS, type Locale } from "../i18n";
import { classifyKp, classifyRadiationRisk } from "../pollers/solar";

describe("formatCoords", () => {
  it("names the hemisphere instead of using a sign", () => {
    expect(formatCoords(-51.06, 81.04)).toBe("51.1° S, 81.0° E");
    expect(formatCoords(45.5, -113.49)).toBe("45.5° N, 113.5° W");
  });

  it("treats the equator and prime meridian as north and east", () => {
    expect(formatCoords(0, 0)).toBe("0.0° N, 0.0° E");
  });

  it("writes west as O in French and leaves the other three letters alone", () => {
    expect(formatCoords(45.5, -113.49, "fr")).toBe("45.5° N, 113.5° O");
    expect(formatCoords(-51.06, 81.04, "fr")).toBe("51.1° S, 81.0° E");
  });

  it("is unchanged in English, with or without the language named", () => {
    expect(formatCoords(45.5, -113.49, "en")).toBe("45.5° N, 113.5° W");
    expect(formatCoords(-51.06, 81.04, "en")).toBe(formatCoords(-51.06, 81.04));
  });

  it("has letters for every language the site offers", () => {
    for (const locale of Object.keys(TRANSLATIONS) as Locale[]) {
      expect(formatCoords(-10, -20, locale)).toMatch(/^10\.0° \S, 20\.0° \S$/);
    }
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

describe("formatDuration in French", () => {
  it("uses the French abbreviations for days and minutes", () => {
    expect(formatDuration(43, "fr")).toBe("43 s");
    expect(formatDuration(463, "fr")).toBe("7 min 43 s");
    expect(formatDuration(5 * 3600 + 4 * 60 + 59, "fr")).toBe("5 h 04 min");
    expect(formatDuration(86_400 + 6 * 3600, "fr")).toBe("1 j 6 h");
    expect(formatDuration(40 * 86_400 + 5000, "fr")).toBe("40 j");
    expect(formatDuration(-12, "fr")).toBe("0 s");
  });

  it("is unchanged in English, with or without the language named", () => {
    for (const seconds of [0, 43, 463, 18_299, 108_000, 3_460_000]) {
      expect(formatDuration(seconds, "en")).toBe(formatDuration(seconds));
    }
    expect(formatDuration(86_400 + 6 * 3600, "en")).toBe("1 d 6 h");
  });

  it("has a wording for every language the site offers", () => {
    for (const locale of Object.keys(TRANSLATIONS) as Locale[]) {
      expect(formatDuration(90_061, locale)).toMatch(/^1 \S+ 1 \S+$/);
      expect(formatPeriod(92.9, locale)).toMatch(/^92 \S+ 54 \S+$/);
    }
  });
});

describe("formatPeriod", () => {
  it("uses the French abbreviation for minutes", () => {
    expect(formatPeriod(92.9, "fr")).toBe("92 min 54 s");
    expect(formatPeriod(0, "fr")).toBe("—");
  });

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

describe("space weather words", () => {
  const translator = (locale: Locale) => (key: string) => {
    const [section, field] = key.split(".");
    return TRANSLATIONS[locale]?.[section]?.[field] ?? key;
  };
  const en = translator("en");
  const fr = translator("fr");

  it("translates every Kp label the server can send", () => {
    for (let kp = 0; kp <= 9; kp++) {
      const label = classifyKp(kp);
      // English is unchanged; French is a real translation, not the key.
      expect(kpLabelText(label, en)).toBe(label);
      expect(kpLabelText(label, fr)).not.toBe(label);
      expect(kpLabelText(label, fr)).not.toMatch(/^weather\./);
    }
    expect(kpLabelText("Quiet", fr)).toBe("Calme");
    expect(kpLabelText("Severe Storm", fr)).toBe("Tempête sévère");
  });

  it("translates every radiation risk level the server can send", () => {
    const levels = [
      classifyRadiationRisk(0, 0, 0),
      classifyRadiationRisk(4, 0, 0),
      classifyRadiationRisk(5, 0, 0),
      classifyRadiationRisk(7, 0, 0),
    ];
    expect(levels).toEqual(["low", "moderate", "high", "severe"]);
    for (const level of levels) {
      expect(radiationRiskText(level, en, "en")).toBe(level);
      expect(radiationRiskText(level, fr, "fr")).not.toMatch(/^weather\./);
    }
    expect(levels.map((level) => radiationRiskText(level, fr, "fr"))).toEqual([
      "faible",
      "modéré",
      "élevé",
      "sévère",
    ]);
  });

  it("shows a word it does not know as the server sent it", () => {
    expect(kpLabelText("Extreme Storm", fr)).toBe("Extreme Storm");
    expect(radiationRiskText("unknown", fr, "fr")).toBe("unknown");
  });

  it("has the label words in both languages", () => {
    expect(en("next.xray")).toBe("X-ray");
    expect(fr("next.xray")).toBe("Rayons X");
    expect(en("next.colon")).toBe(":");
    expect(fr("next.colon")).toBe("\u00a0:");
  });
});

describe("isStreamDelayed", () => {
  const NOW = Date.UTC(2026, 11, 22, 12, 0, 0);

  it("is false while messages keep arriving", () => {
    expect(isStreamDelayed(NOW - 1_000, NOW)).toBe(false);
    expect(isStreamDelayed(NOW - STREAM_DELAY_MS, NOW)).toBe(false);
  });

  it("is true once nothing has arrived for more than ten minutes", () => {
    expect(isStreamDelayed(NOW - STREAM_DELAY_MS - 1, NOW)).toBe(true);
    expect(isStreamDelayed(NOW - 3 * 60 * 60 * 1000, NOW)).toBe(true);
  });

  it("is false before the first message and before the clock is known", () => {
    expect(isStreamDelayed(null, NOW)).toBe(false);
    expect(isStreamDelayed(NOW - STREAM_DELAY_MS - 1, null)).toBe(false);
  });

  it("has the warning text in both languages", () => {
    for (const locale of ["en", "fr"] as Locale[]) {
      expect(TRANSLATIONS[locale].next.feedDelayed).toBeTruthy();
      expect(TRANSLATIONS[locale].next.feedDelayedHint).toBeTruthy();
      expect(TRANSLATIONS[locale].next.relayNone).toBeTruthy();
      expect(TRANSLATIONS[locale].sys.relaysNone).toBeTruthy();
    }
  });
});

describe("page language", () => {
  const locales = Object.keys(TRANSLATIONS) as Locale[];

  it("declares a language for every locale the site offers", () => {
    expect(Object.keys(PAGE_LANGUAGE).sort()).toEqual([...locales].sort());
    for (const locale of locales) {
      // A primary language subtag, optionally with a region: "fr" or "fr-CA".
      expect(PAGE_LANGUAGE[locale]).toMatch(/^[a-z]{2,3}(-[A-Z]{2})?$/);
    }
  });

  it("declares French for French and English for English", () => {
    expect(PAGE_LANGUAGE.fr).toBe("fr");
    expect(PAGE_LANGUAGE.en).toBe("en");
  });

  it("words the skip link in each language", () => {
    expect(TRANSLATIONS.en.common.skipToMain).toBe("Skip to main content");
    expect(TRANSLATIONS.fr.common.skipToMain).toBeTruthy();
    expect(TRANSLATIONS.fr.common.skipToMain).not.toBe(TRANSLATIONS.en.common.skipToMain);
  });
});
