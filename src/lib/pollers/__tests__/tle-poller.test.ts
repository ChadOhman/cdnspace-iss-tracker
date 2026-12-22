/**
 * Tests for the TLE poller's source selection.
 *
 * Regression: in Dec 2026 CelesTrak started answering 403 and the last-resort
 * mirror served a planned-trajectory set ("ISS [Segment 60]") whose epoch was
 * 12 days in the future. Propagating it back to "now" put the station about
 * 4,000 km from its real position and made the orbit counter read #1.
 */

import { describe, it, expect, beforeEach, afterEach, jest } from "@jest/globals";
import {
  pollTle,
  startTle,
  getCurrentTle,
  getTleSnapshot,
  isReusableSnapshot,
  checkTleEpoch,
  tleEpochToMs,
  resetTleCacheForTests,
} from "../tle-poller";

// Real element sets captured 2026-12-21.
const NORAD = {
  line1: "1 25544U 98067A   26354.80248596  .00003030  00000-0  61201-4 0  9992",
  line2: "2 25544  51.6321  96.4588 0006895 150.0174 210.1211 15.49933219600680",
};
const FUTURE_SEGMENT = {
  line1: "1 25544C 98067A   27002.25486111 -.00067307  00000+0 -11719-2 0   603",
  line2: "2 25544  51.6333  34.7571 0006525 194.1908 217.0011 15.50111070    14",
};
const NOW = Date.UTC(2026, 11, 21, 14, 0, 0);

function respond(body: string, contentType: string, ok = true) {
  return {
    ok,
    status: ok ? 200 : 403,
    headers: { get: (h: string) => (h.toLowerCase() === "content-type" ? contentType : null) },
    text: async () => body,
  };
}

function mockSources(byHost: Record<string, ReturnType<typeof respond>>) {
  const fetchMock = jest.fn(async (input: unknown) => {
    const host = new URL(String(input)).hostname;
    return byHost[host] ?? respond("<html>403</html>", "text/html", false);
  });
  global.fetch = fetchMock as unknown as typeof fetch;
  return fetchMock;
}

describe("tleEpochToMs", () => {
  it("parses the YYDDD.fraction epoch field", () => {
    // Day 354.80248596 of 2026 = Dec 20, 19:15:34 UTC
    expect(new Date(tleEpochToMs(NORAD.line1)).toISOString().slice(0, 16)).toBe("2026-12-20T19:15");
  });
});

describe("checkTleEpoch", () => {
  it("accepts a set fitted within the last day", () => {
    expect(checkTleEpoch(NORAD, NOW)).toBeNull();
  });

  it("rejects a set whose epoch is days in the future", () => {
    expect(checkTleEpoch(FUTURE_SEGMENT, NOW)).toBe("future-epoch");
  });

  it("rejects a set that is weeks old", () => {
    expect(checkTleEpoch(NORAD, NOW + 30 * 86_400_000)).toBe("stale-epoch");
  });
});

describe("pollTle", () => {
  const realFetch = global.fetch;

  beforeEach(() => {
    resetTleCacheForTests();
    jest.useFakeTimers({ now: NOW });
    jest.spyOn(console, "log").mockImplementation(() => {});
    jest.spyOn(console, "warn").mockImplementation(() => {});
    jest.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
    global.fetch = realFetch;
  });

  it("skips a future-dated set and uses the next source", async () => {
    mockSources({
      // CelesTrak down (default 403), first mirror serves the bad segment…
      "db.satnogs.org": respond(
        JSON.stringify([{ tle1: FUTURE_SEGMENT.line1, tle2: FUTURE_SEGMENT.line2 }]),
        "application/json"
      ),
      // …and the plain-text mirror has the real catalogue set.
      "live.ariss.org": respond(`ISS (ZARYA)\n${NORAD.line1}\n${NORAD.line2}\n`, "text/plain"),
    });

    expect(await pollTle()).toEqual(NORAD);
    expect(getCurrentTle()).toEqual(NORAD);
  });

  it("reads SatNOGS-style JSON arrays", async () => {
    mockSources({
      "db.satnogs.org": respond(
        JSON.stringify([{ tle0: "0 ISS (ZARYA)", tle1: NORAD.line1, tle2: NORAD.line2 }]),
        "application/json"
      ),
    });
    expect(await pollTle()).toEqual(NORAD);
  });

  it("keeps a good cached set when every source turns bad", async () => {
    mockSources({
      "live.ariss.org": respond(`ISS (ZARYA)\n${NORAD.line1}\n${NORAD.line2}\n`, "text/plain"),
    });
    await pollTle();

    mockSources({
      "tle.ivanstanojevic.me": respond(JSON.stringify(FUTURE_SEGMENT), "application/json"),
    });
    expect(await pollTle()).toEqual(NORAD);
  });

  it("ignores element sets for other satellites", async () => {
    const other = {
      line1: NORAD.line1.replace("25544", "07530"),
      line2: NORAD.line2.replace("25544", "07530"),
    };
    mockSources({
      "live.ariss.org": respond(`AO-07\n${other.line1}\n${other.line2}\n`, "text/plain"),
    });
    expect(await pollTle()).toBeNull();
  });
});

describe("shared element cache", () => {
  const realFetch = global.fetch;

  beforeEach(() => {
    resetTleCacheForTests();
    jest.useFakeTimers({ now: NOW });
    jest.spyOn(console, "log").mockImplementation(() => {});
    jest.spyOn(console, "warn").mockImplementation(() => {});
    jest.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
    global.fetch = realFetch;
    resetTleCacheForTests();
  });

  // Regression: Next bundles this module once for the background pollers and
  // once per API route. With a module-level cache, /api/orbit and /api/passes
  // fetched their own set on first use and never saw the poller's refreshes.
  it("is seen by every copy of the module in the process", async () => {
    const loadCopy = () => {
      let copy!: typeof import("../tle-poller");
      jest.isolateModules(() => {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        copy = require("../tle-poller");
      });
      return copy;
    };
    const pollerCopy = loadCopy();
    const routeCopy = loadCopy();
    expect(routeCopy.getCurrentTle).not.toBe(pollerCopy.getCurrentTle);

    const fetchMock = mockSources({
      "live.ariss.org": respond(`ISS (ZARYA)\n${NORAD.line1}\n${NORAD.line2}\n`, "text/plain"),
    });
    await pollerCopy.pollTle();
    const fetchesAfterPoll = fetchMock.mock.calls.length;

    // The route's copy sees the refreshed set without fetching anything itself.
    expect(routeCopy.getCurrentTle()).toEqual(NORAD);
    expect(fetchMock.mock.calls.length).toBe(fetchesAfterPoll);
  });

  it("shares one round of fetches between overlapping polls", async () => {
    const fetchMock = mockSources({
      "live.ariss.org": respond(`ISS (ZARYA)\n${NORAD.line1}\n${NORAD.line2}\n`, "text/plain"),
    });
    const [a, b] = await Promise.all([pollTle(), pollTle()]);
    expect(a).toEqual(NORAD);
    expect(b).toEqual(NORAD);
    const hosts = fetchMock.mock.calls.map((c) => new URL(String(c[0])).hostname);
    expect(hosts.filter((h) => h === "live.ariss.org")).toHaveLength(1);

    // A later poll starts a fresh round.
    await pollTle();
    const hostsAfter = fetchMock.mock.calls.map((c) => new URL(String(c[0])).hostname);
    expect(hostsAfter.filter((h) => h === "live.ariss.org")).toHaveLength(2);
  });
});

describe("isReusableSnapshot", () => {
  const HOUR = 60 * 60 * 1000;
  const saved = (ageMs: number, tle = NORAD) => ({ tle, fetchedAt: NOW - ageMs });

  it("accepts a set fetched under one poll interval ago", () => {
    expect(isReusableSnapshot(saved(5 * 60 * 1000), NOW)).toBe(true);
    expect(isReusableSnapshot(saved(2 * HOUR - 1), NOW)).toBe(true);
  });

  it("rejects a set fetched a full poll interval ago or more", () => {
    expect(isReusableSnapshot(saved(2 * HOUR), NOW)).toBe(false);
    expect(isReusableSnapshot(saved(26 * HOUR), NOW)).toBe(false);
  });

  it("rejects a fetch time in the future", () => {
    expect(isReusableSnapshot(saved(-1000), NOW)).toBe(false);
  });

  it("rejects nothing saved, a malformed set, and an unusable epoch", () => {
    expect(isReusableSnapshot(null, NOW)).toBe(false);
    expect(isReusableSnapshot(saved(1000, { line1: "1 25544U", line2: "2 25544" }), NOW)).toBe(false);
    expect(
      isReusableSnapshot(saved(1000, { line1: NORAD.line1.replace("25544", "20580"), line2: NORAD.line2 }), NOW)
    ).toBe(false);
    expect(isReusableSnapshot(saved(1000, FUTURE_SEGMENT), NOW)).toBe(false);
    expect(
      isReusableSnapshot({ fetchedAt: NOW - 1000 } as unknown as Parameters<typeof isReusableSnapshot>[0], NOW)
    ).toBe(false);
  });
});

describe("startTle", () => {
  const realFetch = global.fetch;
  const MINUTE = 60 * 1000;
  const fromAriss = () =>
    mockSources({
      "live.ariss.org": respond(`ISS (ZARYA)\n${NORAD.line1}\n${NORAD.line2}\n`, "text/plain"),
    });

  beforeEach(() => {
    resetTleCacheForTests();
    jest.useFakeTimers({ now: NOW });
    jest.spyOn(console, "log").mockImplementation(() => {});
    jest.spyOn(console, "warn").mockImplementation(() => {});
    jest.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
    global.fetch = realFetch;
    resetTleCacheForTests();
  });

  // Regression: three restarts in nine minutes on 2026-12-22 each fetched
  // from CelesTrak, and the next restart was answered with 403.
  it("reuses a recently fetched set without asking any source", async () => {
    const fetchMock = fromAriss();
    const fetchedAt = NOW - 12 * MINUTE;

    const tle = await startTle(async () => ({ tle: NORAD, fetchedAt }));

    expect(tle).toEqual(NORAD);
    expect(getCurrentTle()).toEqual(NORAD);
    expect(getTleSnapshot()).toEqual({ tle: NORAD, fetchedAt });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("fetches when the saved set is too old", async () => {
    const fetchMock = fromAriss();

    const tle = await startTle(async () => ({ tle: NORAD, fetchedAt: NOW - 3 * 60 * MINUTE }));

    expect(tle).toEqual(NORAD);
    expect(fetchMock).toHaveBeenCalled();
    expect(getTleSnapshot()?.fetchedAt).toBe(NOW);
  });

  it("fetches when nothing was saved", async () => {
    const fetchMock = fromAriss();

    await startTle(async () => null);

    expect(fetchMock).toHaveBeenCalled();
    expect(getTleSnapshot()).toEqual({ tle: NORAD, fetchedAt: NOW });
  });

  it("fetches when the saved set cannot be loaded", async () => {
    const fetchMock = fromAriss();

    const tle = await startTle(async () => {
      throw new Error("connect ECONNREFUSED");
    });

    expect(tle).toEqual(NORAD);
    expect(fetchMock).toHaveBeenCalled();
  });

  it("stops waiting for a slow load and fetches", async () => {
    const fetchMock = fromAriss();

    const started = startTle(() => new Promise(() => {}));
    await jest.advanceTimersByTimeAsync(2000);

    expect(await started).toEqual(NORAD);
    expect(fetchMock).toHaveBeenCalled();
  });

  it("does not reuse a saved set whose epoch is unusable", async () => {
    const fetchMock = fromAriss();

    const tle = await startTle(async () => ({ tle: FUTURE_SEGMENT, fetchedAt: NOW - MINUTE }));

    expect(tle).toEqual(NORAD);
    expect(fetchMock).toHaveBeenCalled();
  });

  it("makes a request that arrives during startup wait instead of fetching", async () => {
    const fetchMock = fromAriss();
    let release!: (value: { tle: typeof NORAD; fetchedAt: number }) => void;
    const loading = new Promise<{ tle: typeof NORAD; fetchedAt: number }>((resolve) => {
      release = resolve;
    });

    const started = startTle(() => loading);
    const fromRoute = pollTle();
    release({ tle: NORAD, fetchedAt: NOW - MINUTE });

    expect(await fromRoute).toEqual(NORAD);
    expect(await started).toEqual(NORAD);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("has no fetch time for a set that no source confirmed", async () => {
    // Every source fails except one serving a set dated in the future.
    mockSources({
      "db.satnogs.org": respond(
        JSON.stringify([{ tle1: FUTURE_SEGMENT.line1, tle2: FUTURE_SEGMENT.line2 }]),
        "application/json"
      ),
    });

    expect(await pollTle()).toEqual(FUTURE_SEGMENT);
    expect(getTleSnapshot()).toBeNull();
  });

  it("keeps the earlier fetch time when a later poll falls back to the cached set", async () => {
    fromAriss();
    await pollTle();
    jest.setSystemTime(NOW + 2 * 60 * MINUTE);
    mockSources({});

    expect(await pollTle()).toEqual(NORAD);
    expect(getTleSnapshot()).toEqual({ tle: NORAD, fetchedAt: NOW });
  });
});
