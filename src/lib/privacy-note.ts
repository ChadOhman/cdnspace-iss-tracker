/**
 * What the privacy page lists, kept apart from the page so a test can hold it
 * to the code: every cookie the site can set has a line, and every line has
 * wording in each language.
 *
 * The facts behind the wording were checked against the code and the live
 * site on `PRIVACY_CHECKED_ON`. Check again, and move the date, when the site
 * starts storing something new or loading from a new outside host.
 */

import { CLOCK_COOKIE } from "./clock-store";
import { LOCALE_COOKIE } from "./locale-store";
import { ZONE_COOKIE } from "./time-zone";
import { UNITS_COOKIE } from "./units-store";

/** The day the page's statements were last checked, as YYYY-MM-DD. */
export const PRIVACY_CHECKED_ON = "2026-12-24";

/** Where Cloudflare describes what its analytics script does and does not do. */
export const CLOUDFLARE_ANALYTICS_URL = "https://www.cloudflare.com/web-analytics/";

export const PRIVACY_CONTACT = "cdnspace@chadohman.ca";

/** Each cookie the site can set, with the translation key that explains it. */
export const PRIVACY_COOKIES: readonly { name: string; key: string }[] = [
  { name: LOCALE_COOKIE, key: "privacy.cookieLocale" },
  { name: UNITS_COOKIE, key: "privacy.cookieUnits" },
  { name: CLOCK_COOKIE, key: "privacy.cookieClock" },
  { name: ZONE_COOKIE, key: "privacy.cookieZone" },
];

/** What the site keeps in the browser's storage. */
export const PRIVACY_STORAGE_KEYS: readonly string[] = [
  "privacy.storageChoices",
  "privacy.storageLocation",
  "privacy.storagePasses",
  "privacy.storageLayout",
  "privacy.storageCharts",
  "privacy.storageScroll",
];

/** The outside services a reader's browser contacts, other than Cloudflare. */
export const PRIVACY_OTHER_KEYS: readonly string[] = [
  "privacy.otherUnpkg",
  "privacy.otherEsri",
  "privacy.otherYoutube",
  "privacy.otherWikimedia",
  "privacy.otherTelescope",
  "privacy.otherLinks",
];

/** The checked date written out for a reader, in their language. */
export function formatCheckedDate(language: string, isoDay: string = PRIVACY_CHECKED_ON): string {
  return new Intl.DateTimeFormat(language, { dateStyle: "long", timeZone: "UTC" }).format(
    new Date(`${isoDay}T00:00:00Z`)
  );
}
