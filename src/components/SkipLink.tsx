"use client";

import { useLocale } from "@/context/LocaleContext";

/**
 * The first thing a keyboard reaches on every page: a link past the header to
 * the main content. Hidden until it has focus. Worded in the reader's
 * language, since the page now declares that language.
 */
export function SkipLink() {
  const { t } = useLocale();
  return (
    <a
      href="#main"
      className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-[#00e5ff] focus:px-3 focus:py-1 focus:text-[#0a0e14] focus:text-xs focus:font-bold"
    >
      {t("common.skipToMain")}
    </a>
  );
}
