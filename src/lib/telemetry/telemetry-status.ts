import { TELEMETRY_STALE_MS, TELEMETRY_BOOT_GRACE_MS } from "@/lib/constants";

export interface TelemetryStatusInput {
  now: number;
  /** When we last received any NASA update, or null if none since start. */
  lastUpdateAt: number | null;
  /** When the pollers started (for the post-restart grace period). */
  startedAt: number;
}

export interface TelemetryStatusDecision {
  /** Show the "awaiting telemetry" bar. */
  stale: boolean;
  /** Data is genuinely flowing again: an operator note should be cleared. */
  recovered: boolean;
}

/**
 * Pure decision behind the telemetry alert bar.
 * - Nothing received yet: stale only after the boot grace period, so a
 *   restart doesn't flash the bar before NASA's first update arrives.
 * - Otherwise: stale once the last update is older than TELEMETRY_STALE_MS.
 * - "recovered" requires an update to have actually arrived, so the grace
 *   period never counts as recovery (it would wipe a note restored from DB).
 */
export function decideTelemetryStatus({
  now,
  lastUpdateAt,
  startedAt,
}: TelemetryStatusInput): TelemetryStatusDecision {
  const stale =
    lastUpdateAt == null
      ? now - startedAt > TELEMETRY_BOOT_GRACE_MS
      : now - lastUpdateAt > TELEMETRY_STALE_MS;
  return { stale, recovered: !stale && lastUpdateAt != null };
}
