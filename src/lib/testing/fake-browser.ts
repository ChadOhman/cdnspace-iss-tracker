/**
 * A stand-in for the browser in tests of the reader's saved choices: storage
 * and cookies that can be made to fail, and the events a page listens for.
 * The tests run without a browser, so this is put where `window` would be.
 */

type Listener = (event: { key: string | null }) => void;

export function fakeBrowser({
  blocked = false,
  cookiesBlocked = false,
  protocol = "https:",
}: {
  /** Storage throws, as in some private modes. */
  blocked?: boolean;
  /** Cookies throw too. */
  cookiesBlocked?: boolean;
  protocol?: "https:" | "http:";
} = {}) {
  const items = new Map<string, string>();
  /** Cookies by name, with their values as written (still encoded). */
  const cookies = new Map<string, string>();
  /** Every text assigned to `document.cookie`, attributes included. */
  const cookieWrites: string[] = [];
  const listeners = new Map<string, Set<Listener>>();
  const browser = {
    items,
    cookies,
    cookieWrites,
    location: { protocol },
    document: {
      get cookie(): string {
        if (cookiesBlocked) throw new Error("cookies are blocked");
        return [...cookies].map(([name, value]) => `${name}=${value}`).join("; ");
      },
      set cookie(text: string) {
        if (cookiesBlocked) throw new Error("cookies are blocked");
        cookieWrites.push(text);
        const pair = text.split(";")[0];
        const eq = pair.indexOf("=");
        const name = pair.slice(0, eq).trim();
        // A cookie written with no time left to live is removed, as in a browser.
        if (/;\s*Max-Age=0\s*(;|$)/i.test(text)) cookies.delete(name);
        else cookies.set(name, pair.slice(eq + 1).trim());
      },
    },
    localStorage: {
      getItem: (key: string) => {
        if (blocked) throw new Error("storage is blocked");
        return items.get(key) ?? null;
      },
      setItem: (key: string, value: string) => {
        if (blocked) throw new Error("storage is blocked");
        items.set(key, value);
      },
    },
    addEventListener: (type: string, listener: Listener) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(listener);
    },
    removeEventListener: (type: string, listener: Listener) => {
      listeners.get(type)?.delete(listener);
    },
    dispatchEvent: (event: { type: string }) => {
      for (const listener of listeners.get(event.type) ?? []) listener({ key: null });
      return true;
    },
    /** What another tab saving a value looks like from this one. */
    changedElsewhere: (key: string, value: string) => {
      items.set(key, value);
      for (const listener of listeners.get("storage") ?? []) listener({ key });
    },
    listenerCount: () => [...listeners.values()].reduce((sum, set) => sum + set.size, 0),
  };
  (globalThis as { window?: unknown }).window = browser;
  return browser;
}

/** Back to how the tests start, and how the server is: no browser at all. */
export function noBrowser(): void {
  delete (globalThis as { window?: unknown }).window;
}
