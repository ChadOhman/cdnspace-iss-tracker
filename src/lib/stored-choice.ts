/**
 * One of the reader's choices, kept in this browser so it is still set on
 * their next visit. The language and the units are each one of these.
 *
 * The server cannot see what is stored here, so it always renders the
 * default first. A returning reader with another choice sees the default for
 * a moment before the page switches.
 */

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
  values,
  fallback,
}: {
  /** Where it is kept in the browser's storage. */
  key: string;
  values: readonly T[];
  fallback: T;
}): StoredChoice<T> {
  const changeEvent = `stored-choice:${key}`;

  /**
   * The choice made on this page. It is kept here as well as in storage so
   * the choice still applies in a browser that blocks storage; it just is not
   * remembered there.
   */
  let chosen: T | null = null;

  function parse(raw: string | null | undefined): T {
    return (values as readonly string[]).includes(raw ?? "") ? (raw as T) : fallback;
  }

  function read(): T {
    if (typeof window === "undefined") return fallback;
    if (chosen) return chosen;
    try {
      return parse(window.localStorage.getItem(key));
    } catch {
      // Storage can be blocked; the default still works.
      return fallback;
    }
  }

  function store(value: T): void {
    if (typeof window === "undefined") return;
    chosen = value;
    try {
      window.localStorage.setItem(key, value);
    } catch {
      // Not saved; it still applies until the page is closed.
    }
    window.dispatchEvent(new Event(changeEvent));
  }

  function subscribe(onChange: () => void): () => void {
    if (typeof window === "undefined") return () => {};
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
