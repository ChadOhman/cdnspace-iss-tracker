"use client";

import React, { createContext, useContext, useEffect, useState } from "react";
import { type Locale, PAGE_LANGUAGE, TRANSLATIONS } from "@/lib/i18n";

interface LocaleContextValue {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: (key: string) => string;
}

const LocaleContext = createContext<LocaleContextValue | null>(null);

export function LocaleProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocale] = useState<Locale>("en");

  // The server sends the page in English and says so on the document. When the
  // reader switches language the document has to follow: screen readers pick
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
    <LocaleContext.Provider value={{ locale, setLocale, t }}>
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
