import { describe, it, expect } from "@jest/globals";
import { decideTelemetryStatus } from "../telemetry-status";
import { TELEMETRY_STALE_MS, TELEMETRY_BOOT_GRACE_MS } from "@/lib/constants";

const START = 1_000_000_000_000;

describe("decideTelemetryStatus", () => {
  it("is not stale during the boot grace period when nothing has arrived yet", () => {
    const d = decideTelemetryStatus({ now: START + TELEMETRY_BOOT_GRACE_MS - 1, lastUpdateAt: null, startedAt: START });
    expect(d).toEqual({ stale: false, recovered: false });
  });

  it("goes stale once the grace period passes with no update ever received", () => {
    const d = decideTelemetryStatus({ now: START + TELEMETRY_BOOT_GRACE_MS + 1, lastUpdateAt: null, startedAt: START });
    expect(d).toEqual({ stale: true, recovered: false });
  });

  it("never treats the grace period as recovery (a restored note must survive a restart)", () => {
    const d = decideTelemetryStatus({ now: START + 1000, lastUpdateAt: null, startedAt: START });
    expect(d.recovered).toBe(false);
  });

  it("is flowing and recovered when an update arrived recently", () => {
    const now = START + 60 * 60 * 1000;
    const d = decideTelemetryStatus({ now, lastUpdateAt: now - 5000, startedAt: START });
    expect(d).toEqual({ stale: false, recovered: true });
  });

  it("goes stale when the last update is older than the threshold", () => {
    const now = START + 60 * 60 * 1000;
    const d = decideTelemetryStatus({ now, lastUpdateAt: now - TELEMETRY_STALE_MS - 1, startedAt: START });
    expect(d).toEqual({ stale: true, recovered: false });
  });

  it("is not stale exactly at the threshold", () => {
    const now = START + 60 * 60 * 1000;
    const d = decideTelemetryStatus({ now, lastUpdateAt: now - TELEMETRY_STALE_MS, startedAt: START });
    expect(d.stale).toBe(false);
  });
});
