/**
 * Tests for how the new overview reads the events feed.
 *
 * Regression: /api/events returns an `active` list that also carries events
 * which are only scheduled. The first version of the overview trusted the list
 * name and announced a docking six weeks away as "Happening now".
 */

import { describe, it, expect } from "@jest/globals";
import type { ISSEvent } from "@/lib/types";
import { pickStationEvents } from "../hooks";

function event(id: string, status: ISSEvent["status"], scheduledStart: number): ISSEvent {
  return {
    id,
    type: "docking",
    title: id,
    description: "",
    status,
    scheduledStart,
    scheduledEnd: scheduledStart + 3_600_000,
    actualStart: null,
    actualEnd: null,
    metadata: {},
  };
}

describe("pickStationEvents", () => {
  it("does not call a scheduled event in the active list in progress", () => {
    const docking = event("docking", "scheduled", 5_000);
    const picked = pickStationEvents({ active: [docking], upcoming: [docking] });

    expect(picked.active).toBeNull();
    expect(picked.upcoming.map((e) => e.id)).toEqual(["docking"]);
  });

  it("reports an event in progress wherever it is listed", () => {
    const eva = event("eva", "active", 1_000);
    expect(pickStationEvents({ active: [eva], upcoming: [] }).active?.id).toBe("eva");
    expect(pickStationEvents({ active: [], upcoming: [eva] }).active?.id).toBe("eva");
  });

  it("lists what is to come soonest first, without duplicates or finished events", () => {
    const picked = pickStationEvents({
      active: [event("later", "scheduled", 9_000)],
      upcoming: [
        event("later", "scheduled", 9_000),
        event("sooner", "scheduled", 2_000),
        event("done", "completed", 1_000),
        event("off", "cancelled", 3_000),
      ],
    });

    expect(picked.upcoming.map((e) => e.id)).toEqual(["sooner", "later"]);
  });

  it("copes with a feed that has neither list", () => {
    expect(pickStationEvents({})).toEqual({ active: null, upcoming: [] });
  });
});
