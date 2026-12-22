/**
 * A stand-in for the browser in tests of the reader's saved choices: storage
 * that can be made to fail, and the events a page listens for. The tests run
 * without a browser, so this is put where `window` would be.
 */

type Listener = (event: { key: string | null }) => void;

export function fakeBrowser({ blocked = false }: { blocked?: boolean } = {}) {
  const items = new Map<string, string>();
  const listeners = new Map<string, Set<Listener>>();
  const browser = {
    items,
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
