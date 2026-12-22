/**
 * The reader's language, kept in this browser so it is still set on their
 * next visit.
 *
 * It is mirrored into a cookie so the server can send the page in that
 * language from the start.
 */

import type { Locale } from "./i18n";
import { createStoredChoice } from "./stored-choice";

export const LOCALES: readonly Locale[] = ["en", "fr"];
export const DEFAULT_LOCALE: Locale = "en";
export const LOCALE_STORAGE_KEY = "preferences.locale";
export const LOCALE_COOKIE = "pref_locale";

const choice = createStoredChoice<Locale>({
  key: LOCALE_STORAGE_KEY,
  cookie: LOCALE_COOKIE,
  values: LOCALES,
  fallback: DEFAULT_LOCALE,
});

/** The stored text as a language. Anything that is not one of the choices is the default. */
export const parseLocale = choice.parse;
export const readStoredLocale = choice.read;
/** Save the reader's choice and tell everything on this page that reads it. */
export const storeLocale = choice.store;
/** Call `onChange` when the language changes, on this page or in another tab. */
export const subscribeLocale = choice.subscribe;
