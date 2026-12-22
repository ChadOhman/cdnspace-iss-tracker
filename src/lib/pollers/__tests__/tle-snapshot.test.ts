import { describe, it, expect, afterEach, jest } from "@jest/globals";
import {
  TLE_SNAPSHOT_SETTING,
  createTleSnapshotSaver,
  decodeTleSnapshot,
  encodeTleSnapshot,
  nextPollDelay,
} from "../tle-snapshot";
import { getTleSnapshot, resetTleCacheForTests, startTle } from "../tle-poller";

const TLE = {
  line1: "1 25544U 98067A   26354.80248596  .00003030  00000-0  61201-4 0  9992",
  line2: "2 25544  51.6321  96.4588 0006895 150.0174 210.1211 15.49933219600680",
};
const NOW = Date.UTC(2026, 11, 22, 10, 47, 0);
const MINUTE = 60 * 1000;
const INTERVAL = 2 * 60 * MINUTE;
type Save = (value: string) => Promise<void>;

describe("snapshot encoding", () => {
  it("round-trips a snapshot", () => {
    const snapshot = { tle: TLE, fetchedAt: NOW };

    expect(decodeTleSnapshot(encodeTleSnapshot(snapshot))).toEqual(snapshot);
  });

  it.each([
    ["nothing stored", null],
    ["an empty string", ""],
    ["text that is not JSON", "ISS (ZARYA)"],
    ["a JSON value that is not an object", "42"],
    ["JSON null", "null"],
    ["a missing fetch time", JSON.stringify({ line1: TLE.line1, line2: TLE.line2 })],
    ["a fetch time that is not a number", JSON.stringify({ fetchedAt: "now", ...TLE })],
    ["a missing line", JSON.stringify({ fetchedAt: NOW, line1: TLE.line1 })],
  ])("gives null for %s", (_label, raw) => {
    expect(decodeTleSnapshot(raw)).toBeNull();
  });
});

describe("nextPollDelay", () => {
  it("waits a full interval after a fetch made just now", () => {
    expect(nextPollDelay(NOW, NOW, INTERVAL)).toBe(INTERVAL);
  });

  it("waits only the remainder after reusing an earlier fetch", () => {
    expect(nextPollDelay(NOW - 30 * MINUTE, NOW, INTERVAL)).toBe(90 * MINUTE);
  });

  it("fetches at once when the interval has already passed", () => {
    expect(nextPollDelay(NOW - 3 * 60 * MINUTE, NOW, INTERVAL)).toBe(0);
  });

  it("never waits longer than one interval", () => {
    expect(nextPollDelay(NOW + 60 * MINUTE, NOW, INTERVAL)).toBe(INTERVAL);
  });

  it("waits a full interval when no fetch has succeeded", () => {
    expect(nextPollDelay(null, NOW, INTERVAL)).toBe(INTERVAL);
  });
});

describe("createTleSnapshotSaver", () => {
  it("saves a new fetch once", async () => {
    const save = jest.fn<Save>(async () => {});
    const saveSnapshot = createTleSnapshotSaver(save);
    const snapshot = { tle: TLE, fetchedAt: NOW };

    expect(await saveSnapshot(snapshot)).toBe(true);
    expect(await saveSnapshot(snapshot)).toBe(false);

    expect(save).toHaveBeenCalledTimes(1);
    expect(decodeTleSnapshot(save.mock.calls[0][0])).toEqual(snapshot);
  });

  it("saves again when the same set is fetched again later", async () => {
    const save = jest.fn<Save>(async () => {});
    const saveSnapshot = createTleSnapshotSaver(save);

    await saveSnapshot({ tle: TLE, fetchedAt: NOW });
    expect(await saveSnapshot({ tle: TLE, fetchedAt: NOW + INTERVAL })).toBe(true);

    expect(save).toHaveBeenCalledTimes(2);
  });

  it("saves nothing when there is no confirmed set", async () => {
    const save = jest.fn<Save>(async () => {});

    expect(await createTleSnapshotSaver(save)(null)).toBe(false);
    expect(save).not.toHaveBeenCalled();
  });

  it("logs a failed save and tries again next time", async () => {
    const error = jest.spyOn(console, "error").mockImplementation(() => {});
    try {
      const save = jest
        .fn<Save>(async () => {})
        .mockRejectedValueOnce(new Error("db down"));
      const saveSnapshot = createTleSnapshotSaver(save);
      const snapshot = { tle: TLE, fetchedAt: NOW };

      expect(await saveSnapshot(snapshot)).toBe(false);
      expect(await saveSnapshot(snapshot)).toBe(true);

      expect(error).toHaveBeenCalledTimes(1);
      expect(save).toHaveBeenCalledTimes(2);
    } finally {
      error.mockRestore();
    }
  });
});

describe("a run of restarts", () => {
  const realFetch = global.fetch;

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
    global.fetch = realFetch;
    resetTleCacheForTests();
  });

  // What the server does at startup, with the settings table as a Map.
  async function boot(settings: Map<string, string>) {
    resetTleCacheForTests(); // a new process starts with nothing cached
    const saveSnapshot = createTleSnapshotSaver(async (value) => {
      settings.set(TLE_SNAPSHOT_SETTING, value);
    });
    const startedAt = Date.now();
    await startTle(async () => decodeTleSnapshot(settings.get(TLE_SNAPSHOT_SETTING)));
    const fetchedAt = getTleSnapshot()?.fetchedAt ?? null;
    if (fetchedAt === null || fetchedAt >= startedAt) await saveSnapshot(getTleSnapshot());
    return nextPollDelay(fetchedAt, Date.now(), INTERVAL);
  }

  it("asks the sources once, then keeps the two-hour rhythm", async () => {
    jest.useFakeTimers({ now: NOW });
    jest.spyOn(console, "log").mockImplementation(() => {});
    jest.spyOn(console, "warn").mockImplementation(() => {});
    const fetchMock = jest.fn(async () => ({
      ok: true,
      status: 200,
      headers: { get: () => "text/plain" },
      text: async () => `ISS (ZARYA)\n${TLE.line1}\n${TLE.line2}\n`,
    }));
    global.fetch = fetchMock as unknown as typeof fetch;
    const settings = new Map<string, string>();

    // First start: nothing saved, so it fetches and waits a full interval.
    expect(await boot(settings)).toBe(INTERVAL);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Restarts 3, 9 and 39 minutes later reuse that fetch.
    for (const minutes of [3, 9, 39]) {
      jest.setSystemTime(NOW + minutes * MINUTE);
      expect(await boot(settings)).toBe(INTERVAL - minutes * MINUTE);
    }
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // A restart after the interval has passed fetches again.
    jest.setSystemTime(NOW + INTERVAL + MINUTE);
    expect(await boot(settings)).toBe(INTERVAL);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
