import { describe, it, expect } from "@jest/globals";
import {
  SCHEDULE_ASKED_SETTING,
  decodeAskedAt,
  encodeAskedAt,
  scheduleStartDelay,
} from "../schedule-asked";
import { TLE_SNAPSHOT_SETTING } from "../tle-snapshot";

const NOW = Date.UTC(2026, 11, 22, 13, 5, 17);
const MINUTE = 60 * 1000;
const INTERVAL = 15 * MINUTE;

describe("the stored request time", () => {
  it("round-trips a time", () => {
    expect(decodeAskedAt(encodeAskedAt(NOW))).toBe(NOW);
  });

  it("has its own setting name", () => {
    expect(SCHEDULE_ASKED_SETTING).not.toBe(TLE_SNAPSHOT_SETTING);
  });

  it.each([
    ["nothing stored", null],
    ["nothing read", undefined],
    ["an empty string", ""],
    ["text that is not a number", "yesterday"],
    ["a date written out", "2026-12-22T13:05:17Z"],
    ["a negative number", "-5"],
    ["zero", "0"],
    ["a fraction", "1797944717000.5"],
    ["a number too large to be a time", "9".repeat(30)],
    ["JSON", JSON.stringify({ askedAt: NOW })],
  ])("gives null for %s", (_label, raw) => {
    expect(decodeAskedAt(raw)).toBeNull();
  });
});

describe("scheduleStartDelay", () => {
  it("asks at once when no request is known", () => {
    expect(scheduleStartDelay(null, NOW, INTERVAL)).toBe(0);
  });

  it("waits out what is left of the interval after a restart", () => {
    expect(scheduleStartDelay(NOW - 4 * MINUTE, NOW, INTERVAL)).toBe(11 * MINUTE);
    expect(scheduleStartDelay(NOW - 10 * 1000, NOW, INTERVAL)).toBe(INTERVAL - 10 * 1000);
  });

  it("asks at once when the last request is an interval old or more", () => {
    expect(scheduleStartDelay(NOW - INTERVAL, NOW, INTERVAL)).toBe(0);
    expect(scheduleStartDelay(NOW - 3 * 60 * MINUTE, NOW, INTERVAL)).toBe(0);
  });

  it("never waits longer than one interval, even if the stored time is ahead of the clock", () => {
    expect(scheduleStartDelay(NOW + 6 * 60 * MINUTE, NOW, INTERVAL)).toBe(INTERVAL);
  });

  it("keeps a run of restarts to one request per interval", () => {
    // Six restarts in an hour, as on a day of deploys. Each start asks only
    // when its delay is zero; a running process asks again every interval.
    const restarts = [0, 5, 14, 40, 45, 49].map((minute) => NOW + minute * MINUTE);
    const end = NOW + 60 * MINUTE;
    const requests: number[] = [];
    let askedAt: number | null = null;

    restarts.forEach((startedAt, i) => {
      const stoppedAt = restarts[i + 1] ?? end;
      let next = startedAt + scheduleStartDelay(askedAt, startedAt, INTERVAL);
      while (next < stoppedAt) {
        requests.push(next);
        askedAt = next;
        next += INTERVAL;
      }
    });

    expect(requests.map((t) => (t - NOW) / MINUTE)).toEqual([0, 15, 30, 45]);
  });
});
