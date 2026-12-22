/**
 * The reader's saved choices as the server sees them, from the cookies sent
 * with the request. The root layout reads these so the first page it sends is
 * already in the reader's language, units and clock.
 *
 * A missing or unrecognised cookie gives the default, which is what the
 * server sent everyone before cookies were used.
 */

import { CLOCK_COOKIE, parseClock, type ClockFormat } from "./clock-store";
import type { Locale } from "./i18n";
import { LOCALE_COOKIE, parseLocale } from "./locale-store";
import { ZONE_COOKIE, parseZone } from "./time-zone";
import { UNITS_COOKIE, parseUnits, type UnitSystem } from "./units-store";

export interface ServerPreferences {
  locale: Locale;
  units: UnitSystem;
  clock: ClockFormat;
  /** The reader's time zone name, known only for a reader on local time. */
  zone: string | null;
}

/** Every cookie the site sets for the reader's choices. */
export const PREFERENCE_COOKIES = [LOCALE_COOKIE, UNITS_COOKIE, CLOCK_COOKIE, ZONE_COOKIE] as const;

export function preferencesFromCookies(get: (name: string) => string | undefined): ServerPreferences {
  return {
    locale: parseLocale(get(LOCALE_COOKIE)),
    units: parseUnits(get(UNITS_COOKIE)),
    clock: parseClock(get(CLOCK_COOKIE)),
    zone: parseZone(get(ZONE_COOKIE)),
  };
}
