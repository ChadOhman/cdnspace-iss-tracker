/**
 * The reader's language, kept in this browser so it is still set on their
 * next visit.
 *
 * The server always sends English first: it cannot see what is stored here.
 * A returning French reader therefore sees English for a moment before the
 * page switches.
 */

import type { Locale } from "./i18n";

export const LOCALES: readonly Locale[] = ["en", "fr"];
export const DEFAULT_LOCALE: Locale = "en";
export const LOCALE_STORAGE_KEY = "preferences.locale";

const CHANGE_EVENT = "preferences:locale";

/**
 * The choice made on this page. It is kept here as well as in storage so the
 * language still changes in a browser that blocks storage; it just is not
 * remembered there.
 */
let chosen: Locale | null = null;

/** The stored text as a language. Anything that is not one of the choices is the default. */
export function parseLocale(raw: string | null | undefined): Locale {
  return (LOCALES as readonly string[]).includes(raw ?? "") ? (raw as Locale) : DEFAULT_LOCALE;
}

export function readStoredLocale(): Locale {
  if (typeof window === "undefined") return DEFAULT_LOCALE;
  if (chosen) return chosen;
  try {
    return parseLocale(window.localStorage.getItem(LOCALE_STORAGE_KEY));
  } catch {
    // Storage can be blocked; the default still works.
    return DEFAULT_LOCALE;
  }
}

/** Save the reader's choice and tell everything on this page that reads it. */
export function storeLocale(value: Locale): void {
  if (typeof window === "undefined") return;
  chosen = value;
  try {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, value);
  } catch {
    // Not saved; it still applies until the page is closed.
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

/** Call `onChange` when the language changes, on this page or in another tab. */
export function subscribeLocale(onChange: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const onStorage = (event: StorageEvent) => {
    if (event.key !== null && event.key !== LOCALE_STORAGE_KEY) return;
    // Another tab changed it: what is stored now is newer than what was chosen here.
    chosen = null;
    onChange();
  };
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onStorage);
  };
}
