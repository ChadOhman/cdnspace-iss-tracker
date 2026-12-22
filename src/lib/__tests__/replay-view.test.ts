import { describe, it, expect } from "@jest/globals";
import { eventAsOf, isPositionJump, replayUpcomingEvents, secondsToSunlightChange } from "@/lib/replay-view";
import type { ISSEvent } from "@/lib/types";

const HOUR = 3_600_000;
const START = Date.UTC(2026, 11, 21, 11, 20);

function event(overrides: Partial<ISSEvent> = {}): ISSEvent {
  return {
    id: "e1",
    type: "maneuver",
    title: "Relocation",
    description: "",
    status: "completed",
    scheduledStart: START,
    scheduledEnd: START + 2 * HOUR,
    actualStart: START + 4 * 60_000,
    actualEnd: START + 2 * HOUR + 10 * 60_000,
    metadata: {},
    ...overrides,
  };
}

describe("eventAsOf", () => {
  it("reads as scheduled before it started", () => {
    const e = eventAsOf(event(), START - HOUR);
    expect(e.status).toBe("scheduled");
    expect(e.actualStart).toBeNull();
    expect(e.actualEnd).toBeNull();
  });

  it("reads as in progress between its recorded start and end", () => {
    const e = eventAsOf(event(), START + HOUR);
    expect(e.status).toBe("active");
    expect(e.actualStart).toBe(START + 4 * 60_000);
    expect(e.actualEnd).toBeNull();
  });

  it("is not yet in progress between the scheduled and the recorded start", () => {
    expect(eventAsOf(event(), START + 60_000).status).toBe("scheduled");
  });

  it("reads as completed after its recorded end", () => {
    expect(eventAsOf(event(), START + 3 * HOUR).status).toBe("completed");
  });

  it("uses the scheduled window when nothing was recorded", () => {
    const e = event({ status: "scheduled", actualStart: null, actualEnd: null });
    expect(eventAsOf(e, START + HOUR).status).toBe("active");
    expect(eventAsOf(e, START + HOUR).actualStart).toBe(START);
    expect(eventAsOf(e, START + 2 * HOUR).status).toBe("completed");
  });

  it("is never in progress when start and end were recorded at the same moment", () => {
    const e = event({ actualStart: START + 5 * HOUR, actualEnd: START + 5 * HOUR });
    expect(eventAsOf(e, START + 5 * HOUR - 1).status).toBe("scheduled");
    expect(eventAsOf(e, START + 5 * HOUR).status).toBe("completed");
  });

  it("leaves a cancelled event alone", () => {
    const e = event({ status: "cancelled" });
    expect(eventAsOf(e, START + HOUR)).toBe(e);
  });
});

describe("secondsToSunlightChange", () => {
  const at = Date.UTC(2026, 11, 19, 7, 21, 0);

  it("counts the seconds to the change", () => {
    expect(secondsToSunlightChange(at, at + 256_991, at + 247_983)).toBe(257);
  });

  it("is null when the archive shows no change", () => {
    expect(secondsToSunlightChange(at, null, null)).toBeNull();
  });

  it("is null when the archive has a hole just before the change", () => {
    expect(secondsToSunlightChange(at, at + 600_000, at + 120_000)).toBeNull();
  });

  it("never goes negative", () => {
    expect(secondsToSunlightChange(at, at - 2000, at - 9000)).toBe(0);
  });
});

describe("isPositionJump", () => {
  it("accepts consecutive points of one track, even at 100x replay", () => {
    expect(isPositionJump([10, 20], [10.2, 20.3])).toBe(false);
    expect(isPositionJump([10, 20], [15, 26])).toBe(false);
  });

  it("accepts a step across the antimeridian", () => {
    expect(isPositionJump([5, 179], [6, -179])).toBe(false);
  });

  it("flags a jump to another part of the orbit", () => {
    expect(isPositionJump([48.8, 4.3], [-51.6, -176.6])).toBe(true);
    expect(isPositionJump([0, 0], [0, 45])).toBe(true);
  });
});

describe("replayUpcomingEvents", () => {
  const archived = [event({ id: "a" }), event({ id: "b" })];

  it("is undefined when not replaying, so the list reads today's feed", () => {
    expect(replayUpcomingEvents(false, null)).toBeUndefined();
    // Even with an old snapshot still in hand.
    expect(replayUpcomingEvents(false, { upcomingEvents: archived })).toBeUndefined();
  });

  it("is the archived events while replaying", () => {
    expect(replayUpcomingEvents(true, { upcomingEvents: archived })).toBe(archived);
  });

  it("is an empty list when the snapshot recorded no events", () => {
    expect(replayUpcomingEvents(true, { upcomingEvents: null })).toEqual([]);
    expect(replayUpcomingEvents(true, {})).toEqual([]);
  });

  it("is null when nothing is archived for the replay time", () => {
    expect(replayUpcomingEvents(true, null)).toBeNull();
    expect(replayUpcomingEvents(true, undefined)).toBeNull();
  });
});
