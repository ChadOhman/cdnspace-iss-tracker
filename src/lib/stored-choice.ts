/**
 * One of the reader's choices, kept in this browser so it is still set on
 * their next visit. The language, the units and the clock are each one of
 * these.
 *
 * The choice lives in the browser's storage, which also tells other open
 * tabs when it changes. The server cannot see that storage, so the choice is
 * mirrored into a cookie as well: the browser sends it with the request and
 * the server renders the page the way the reader left it (see
 * server-preferences.ts). No cookie is set until the reader makes a choice.
 */

import { cookieString, readCookie } from "./cookie-text";

export interface StoredChoice<T extends string> {
  /** The stored text as a choice. Anything that is not one of the values is the default. */
  parse: (raw: string | null | undefined) => T;
  /** The reader's choice, or the default where there is none or no browser. */
  read: () => T;
  /** Save the reader's choice and tell everything on this page that reads it. */
  store: (value: T) => void;
  /** Call `onChange` when the choice changes, on this page or in another tab. */
  subscribe: (onChange: () => void) => () => void;
}

export function createStoredChoice<T extends string>({
  key,
  cookie,
  values,
  fallback,
}: {
  /** Where it is kept in the browser's storage. */
  key: string;
  /** Name of the cookie that carries it to the server. */
  cookie: string;
  values: readonly T[];
  fallback: T;
}): StoredChoice<T> {
  const changeEvent = `stored-choice:${key}`;

  /**
   * The choice made on this page. It is kept here as well as in storage so
   * the choice still applies in a browser that blocks storage and cookies;
   * it just is not remembered there.
   */
  let chosen: T | null = null;

  function valid(raw: string | null | undefined): T | null {
    return (values as readonly string[]).includes(raw ?? "") ? (raw as T) : null;
  }

  function parse(raw: string | null | undefined): T {
    return valid(raw) ?? fallback;
  }

  function fromStorage(): T | null {
    try {
      return valid(window.localStorage.getItem(key));
    } catch {
      // Storage can be blocked.
      return null;
    }
  }

  function fromCookie(): T | null {
    try {
      return valid(readCookie(window.document.cookie, cookie));
    } catch {
      return null;
    }
  }

  /** Write the cookie when it does not already say `value`. */
  function mirror(value: T): void {
    try {
      if (readCookie(window.document.cookie, cookie) === value) return;
      window.document.cookie = cookieString(cookie, value, {
        secure: window.location.protocol === "https:",
      });
    } catch {
      // No cookie; the server renders the default and the page switches after loading.
    }
  }

  function read(): T {
    if (typeof window === "undefined") return fallback;
    // Storage first: it is what other tabs change. The cookie covers a
    // browser that blocks storage or has cleared it.
    return chosen ?? fromStorage() ?? fromCookie() ?? fallback;
  }

  function store(value: T): void {
    if (typeof window === "undefined") return;
    chosen = value;
    try {
      window.localStorage.setItem(key, value);
    } catch {
      // Not saved here; it still applies until the page is closed.
    }
    mirror(value);
    window.dispatchEvent(new Event(changeEvent));
  }

  function subscribe(onChange: () => void): () => void {
    if (typeof window === "undefined") return () => {};
    // Bring the cookie in step with a choice made before cookies were used,
    // or whose cookie has expired. Nothing chosen means no cookie.
    const known = chosen ?? fromStorage();
    if (known !== null) mirror(known);

    const onStorage = (event: StorageEvent) => {
      if (event.key !== null && event.key !== key) return;
      // Another tab changed it: what is stored now is newer than what was chosen here.
      chosen = null;
      onChange();
    };
    window.addEventListener(changeEvent, onChange);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(changeEvent, onChange);
      window.removeEventListener("storage", onStorage);
    };
  }

  return { parse, read, store, subscribe };
}
