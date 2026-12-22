"use client";

import React, { createContext, useCallback, useContext, useEffect, useState, useSyncExternalStore } from "react";
import { type Locale, PAGE_LANGUAGE, TRANSLATIONS } from "@/lib/i18n";
import { DEFAULT_LOCALE, readStoredLocale, storeLocale, subscribeLocale } from "@/lib/locale-store";

interface LocaleContextValue {
  locale: Locale;
  /** The reader's own choice. Saved in this browser for their next visit. */
  setLocale: (locale: Locale) => void;
  /**
   * A language for this page only, such as one given in its address. Not
   * saved. `null` goes back to the reader's own choice.
   */
  setPageLocale: (locale: Locale | null) => void;
  t: (key: string) => string;
}

const LocaleContext = createContext<LocaleContextValue | null>(null);

export function LocaleProvider({
  children,
  initialLocale = DEFAULT_LOCALE,
}: {
  children: React.ReactNode;
  /** The language the server rendered in, from the reader's cookie. */
  initialLocale?: Locale;
}) {
  // The saved choice. The first render, on the server and while the page
  // starts, uses what the server read from the cookie, so the two match. If
  // the browser's own storage says otherwise the page switches once running.
  const saved = useSyncExternalStore(subscribeLocale, readStoredLocale, () => initialLocale);
  const [pageLocale, setPageLocale] = useState<Locale | null>(null);
  const locale = pageLocale ?? saved;

  const setLocale = useCallback((next: Locale) => {
    setPageLocale(null);
    storeLocale(next);
  }, []);

  // The server says on the document which language it sent. When the reader
  // switches language the document has to follow: screen readers pick
  // their pronunciation from this attribute, and browsers use it to decide
  // whether to offer a translation.
  useEffect(() => {
    document.documentElement.lang = PAGE_LANGUAGE[locale];
  }, [locale]);

  function t(key: string): string {
    const [section, field] = key.split(".");
    if (!section || !field) return key;
    return TRANSLATIONS[locale]?.[section]?.[field] ?? key;
  }

  return (
    <LocaleContext.Provider value={{ locale, setLocale, setPageLocale, t }}>
      {children}
    </LocaleContext.Provider>
  );
}

export function useLocale(): LocaleContextValue {
  const ctx = useContext(LocaleContext);
  if (!ctx) {
    throw new Error("useLocale must be used within a LocaleProvider");
  }
  return ctx;
}
