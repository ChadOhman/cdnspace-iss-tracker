"use client";

import { memo } from "react";
import { useLocale } from "@/context/LocaleContext";
import type { TelemetryStatus } from "@/lib/types";

interface TelemetryAlertBarProps {
  status: TelemetryStatus | null;
}

function formatUtcTime(ms: number): string {
  const d = new Date(ms);
  return `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
}

/**
 * Shown automatically while NASA's ISSLIVE telemetry isn't arriving (the
 * server decides "stale"; see refreshTelemetryStatus). Default wording only
 * states what we can observe. An operator note, if set in /admin, is
 * appended; the server clears it when the feed recovers.
 */
function TelemetryAlertBarInner({ status }: TelemetryAlertBarProps) {
  const { t } = useLocale();
  if (!status?.stale) return null;

  const detail =
    status.lastUpdateAt != null
      ? t("telemetryAlert.since").replace("{time}", formatUtcTime(status.lastUpdateAt))
      : t("telemetryAlert.neverReceived");

  return (
    <div
      role="status"
      style={{
        gridArea: "telemetryalert",
        display: "flex",
        alignItems: "baseline",
        flexWrap: "wrap",
        justifyContent: "center",
        columnGap: 8,
        rowGap: 2,
        padding: "4px 16px",
        background: "rgba(255,170,0,0.08)",
        borderBottom: "1px solid rgba(255,170,0,0.3)",
        fontSize: 10,
        minWidth: 0,
      }}
    >
      <span style={{ color: "var(--color-accent-yellow, #ffaa00)", fontWeight: 700 }}>
        ⚠ {t("telemetryAlert.title")}
      </span>
      <span style={{ color: "var(--color-text-secondary)" }}>{detail}</span>
      <span style={{ color: "var(--color-text-muted)" }}>{t("telemetryAlert.unaffected")}</span>
      {status.note && (
        <span style={{ color: "var(--color-text-primary)", fontWeight: 600 }}>{status.note}</span>
      )}
    </div>
  );
}

export const TelemetryAlertBar = memo(TelemetryAlertBarInner);
