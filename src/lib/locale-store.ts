/**
 * The reader's language, kept in this browser so it is still set on their
 * next visit.
 *
 * The server always sends English first: it cannot see what is stored here.
 * A returning French reader therefore sees English for a moment before the
 * page switches.
 */

import type { Locale } from "./i18n";
import { createStoredChoice } from "./stored-choice";

export const LOCALES: readonly Locale[] = ["en", "fr"];
export const DEFAULT_LOCALE: Locale = "en";
export const LOCALE_STORAGE_KEY = "preferences.locale";

const choice = createStoredChoice<Locale>({
  key: LOCALE_STORAGE_KEY,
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
