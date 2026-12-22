"use client";

import { useEffect, useRef } from "react";
import {
  BUILD_CHECK_INTERVAL_MS,
  nextBuildReload,
  parseReloadRecord,
} from "@/lib/build-check";

const BUILD_ID = process.env.NEXT_PUBLIC_BUILD_ID ?? "";

/** sessionStorage key: scroll positions to put back after the reload. */
const SCROLL_KEY = "scrollRestore";
/** sessionStorage key: which server build this tab last reloaded for. */
const RELOAD_KEY = "buildReload";

const DEFAULT_SCROLL_SELECTORS = [".col-left", ".col-center", ".col-right"];

/**
 * Polls /api/build every 60 seconds. When the server's buildId differs
 * from the client's, saves scroll positions for the given CSS selectors
 * to sessionStorage and reloads the page. On next mount, scroll positions
 * are restored.
 *
 * The poll is set up once per mount. Callers pass a new array on every
 * render and most pages re-render about once a second, so the selectors are
 * read through a ref: if the timer depended on the array it would be cleared
 * and restarted on each render and never reach 60 seconds.
 *
 * @param scrollSelectors - CSS selectors of scrollable containers whose
 *   scrollTop should be preserved across the reload. Defaults to the
 *   dashboard columns.
 */
export function useBuildCheck(
  scrollSelectors: string[] = DEFAULT_SCROLL_SELECTORS
) {
  const selectorsRef = useRef(scrollSelectors);
  useEffect(() => {
    selectorsRef.current = scrollSelectors;
  });

  // Restore scroll positions after a build-triggered reload
  useEffect(() => {
    const saved = sessionStorage.getItem(SCROLL_KEY);
    if (saved) {
      sessionStorage.removeItem(SCROLL_KEY);
      try {
        const parsed = JSON.parse(saved) as Record<string, number>;
        requestAnimationFrame(() => {
          for (const [selector, top] of Object.entries(parsed)) {
            const el = document.querySelector(selector) as HTMLElement | null;
            if (el) el.scrollTop = top;
          }
          // Also restore window scroll
          if (parsed.__window !== undefined) {
            window.scrollTo(0, parsed.__window);
          }
        });
      } catch {
        /* ignore malformed */
      }
    }
  }, []);

  // Poll /api/build every 60s, reload if buildId changed
  useEffect(() => {
    if (!BUILD_ID) return;
    const id = setInterval(async () => {
      try {
        const res = await fetch("/api/build", { cache: "no-store" });
        const body: unknown = await res.json();
        const reload = nextBuildReload({
          clientBuildId: BUILD_ID,
          ok: res.ok,
          body,
          previous: parseReloadRecord(sessionStorage.getItem(RELOAD_KEY)),
        });
        if (!reload) return;
        // Save scroll state before reloading
        const scrollState: Record<string, number> = {};
        for (const sel of selectorsRef.current) {
          const el = document.querySelector(sel) as HTMLElement | null;
          if (el) scrollState[sel] = el.scrollTop;
        }
        scrollState.__window = window.scrollY;
        sessionStorage.setItem(SCROLL_KEY, JSON.stringify(scrollState));
        sessionStorage.setItem(RELOAD_KEY, JSON.stringify(reload));
        window.location.reload();
      } catch {
        /* network error or an answer that is not JSON: try again next interval */
      }
    }, BUILD_CHECK_INTERVAL_MS);
    return () => clearInterval(id);
  }, []);
}
