"use client";

import { useEffect, useState, memo } from "react";
import type { OrbitalState, CrewMember } from "@/lib/types";
import { regionVisibility } from "@/lib/tdrs";
import { formatOrbitNumber } from "@/lib/orbit-number";
import { useLocale } from "@/context/LocaleContext";
import { useUnits } from "@/context/UnitsContext";
import { useTime } from "@/context/TimeContext";
import Flag from "@/components/shared/Flag";
import CrewModal from "@/components/modals/CrewModal";
import type { CrewRoster } from "@/hooks/useTelemetryStream";

interface TopBarProps {
  orbital: OrbitalState | null;
  connected: boolean;
  reconnecting: boolean;
  lastUpdate: number | null;
  visitorCount: number;
  crew: CrewRoster | null;
  /** In replay: the archive has nothing for the chosen time, so the values shown are not archived data. */
  replayUnavailable?: boolean;
}

function TopBarInner({
  orbital,
  connected,
  reconnecting,
  lastUpdate,
  visitorCount,
  crew,
  replayUnavailable = false,
}: TopBarProps) {
  const { t } = useLocale();
  const { distance, speed } = useUnits();
  const { mode, getCurrentTime, formatTime, formatDateTime, clockFormat, setClockFormat, clockLabel } = useTime();
  const isReplay = mode === "SIM";
  const [timeStr, setTimeStr] = useState("");
  const [crewOpen, setCrewOpen] = useState(false);

  const crewMembers = crew?.crew ?? [];
  const expedition = crew?.expedition;


  useEffect(() => {
    // In replay the clock shows the replay time, with its date: it can be days back.
    function tick() {
      setTimeStr(isReplay ? formatDateTime(getCurrentTime()) : formatTime(new Date()));
    }
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [isReplay, getCurrentTime, formatTime, formatDateTime]);

  // The live stream is closed during replay, so "delayed" would only describe that.
  const isDelayed =
    !isReplay && lastUpdate !== null && Date.now() - lastUpdate > 10 * 60 * 1000;

  let connectionEl: React.ReactNode;
  if (isReplay) {
    // Replay never claims to be live. If the archive has nothing for this time,
    // the values on screen are the last live ones, and the label says so.
    const color = replayUnavailable ? "var(--color-accent-orange)" : "var(--color-accent-cyan)";
    connectionEl = (
      <span
        role="status"
        title={replayUnavailable ? t("topbar.replayNoDataHint") : t("topbar.replayHint")}
        style={{ display: "flex", alignItems: "center", gap: 4, whiteSpace: "nowrap" }}
      >
        <span style={{ width: 8, height: 8, borderRadius: 2, background: color, display: "inline-block" }} />
        <span style={{ color, fontWeight: 700 }}>
          {replayUnavailable ? t("topbar.replayNoData") : t("topbar.replay")}
        </span>
      </span>
    );
  } else if (connected) {
    connectionEl = (
      <span style={{ display: "flex", alignItems: "center", gap: 4 }}>
        <span
          className="animate-pulse-live"
          style={{
            width: 8,
            height: 8,
            borderRadius: "50%",
            background: "var(--color-accent-green)",
            display: "inline-block",
          }}
        />
        <span style={{ color: "var(--color-accent-green)" }}>LIVE</span>
      </span>
    );
  } else if (reconnecting) {
    connectionEl = (
      <span style={{ color: "var(--color-accent-orange)" }}>RECONNECTING</span>
    );
  } else {
    connectionEl = (
      <span style={{ color: "var(--color-accent-red)" }}>OFFLINE</span>
    );
  }

  // Period display: Xm Ys
  function formatPeriod(minutes: number): string {
    const m = Math.floor(minutes);
    const s = Math.round((minutes - m) * 60);
    return `${m}m ${s}s`;
  }

  return (
    <div
      className="dashboard-topbar"
      style={{
        gridArea: "topbar",
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        padding: "0 16px",
        background: "var(--color-bg-panel)",
        borderBottom: "1px solid var(--color-border-accent)",
        fontSize: 10,
        color: "var(--color-text-muted)",
        gap: 12,
        overflow: "hidden",
      }}
    >
      {/* Left side */}
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexShrink: 0 }}>
        {connectionEl}
        <span style={{ color: "var(--color-text-primary)", fontWeight: 600 }}>
          <span className="topbar-metrics">🛰️ International Space Station</span>
          <span className="topbar-mobile-title" style={{ display: "none" }}>🛰️ ISS</span>
        </span>
        <span style={{
          padding: "1px 5px",
          borderRadius: 3,
          background: "rgba(255,140,0,0.15)",
          border: "1px solid rgba(255,140,0,0.4)",
          color: "var(--color-accent-orange)",
          fontSize: 8,
          fontWeight: 700,
          letterSpacing: "0.1em",
        }}>
          ALPHA
        </span>
        {visitorCount > 0 && (
          <span style={{ color: "var(--color-text-muted)" }}>
            {visitorCount} online
          </span>
        )}
        <button
          onClick={() => setCrewOpen(true)}
          title={`${crewMembers.length} crew members — click for bios`}
          style={{
            display: "flex",
            alignItems: "center",
            gap: 4,
            padding: "2px 8px",
            background: "transparent",
            border: "1px solid var(--color-border-subtle)",
            borderRadius: 999,
            color: "var(--color-text-muted)",
            cursor: "pointer",
            fontFamily: "inherit",
            fontSize: 10,
          }}
          onMouseEnter={(e) => {
            (e.currentTarget as HTMLButtonElement).style.borderColor =
              "var(--color-accent-cyan)";
            (e.currentTarget as HTMLButtonElement).style.color =
              "var(--color-accent-cyan)";
          }}
          onMouseLeave={(e) => {
            (e.currentTarget as HTMLButtonElement).style.borderColor =
              "var(--color-border-subtle)";
            (e.currentTarget as HTMLButtonElement).style.color =
              "var(--color-text-muted)";
          }}
        >
          <span style={{ display: "inline-flex", alignItems: "center", gap: 2 }}>
            {crewMembers.map((m, i) => (
              <Flag key={`${m.name}-${i}`} code={m.nationality} size={10} />
            ))}
          </span>
          <span style={{ fontSize: 9, letterSpacing: "0.05em" }}>
            {t("panels.crew")}
          </span>
        </button>
      </div>

      {/* Orbital metrics — hidden on mobile */}
      {orbital && (
        <div className="topbar-metrics" style={{ display: "flex", alignItems: "center", gap: 14, overflow: "hidden" }}>
          <span>
            <span style={{ color: "var(--color-text-muted)" }}>{t("topbar.altitude")} </span>
            <span style={{ color: "var(--color-accent-cyan)" }}>
              {(() => { const d = distance(orbital.altitude); return `${d.value.toFixed(1)} ${d.unit}`; })()}
            </span>
          </span>
          <span>
            <span style={{ color: "var(--color-text-muted)" }}>{t("topbar.speed")} </span>
            <span style={{ color: "var(--color-accent-cyan)" }}>
              {(() => { const s = speed(orbital.speedKmH); return `${Math.round(s.value).toLocaleString()} ${s.unit}`; })()}
            </span>
          </span>
          <span>
            <span style={{ color: "var(--color-text-muted)" }}>{t("topbar.latitude")} </span>
            <span style={{ color: "var(--color-text-primary)" }}>
              {orbital.lat >= 0
                ? `+${orbital.lat.toFixed(1)}°`
                : `${orbital.lat.toFixed(1)}°`}
            </span>
          </span>
          <span>
            <span style={{ color: "var(--color-text-muted)" }}>{t("topbar.longitude")} </span>
            <span style={{ color: "var(--color-text-primary)" }}>
              {orbital.lon >= 0
                ? `+${orbital.lon.toFixed(1)}°`
                : `${orbital.lon.toFixed(1)}°`}
            </span>
          </span>
          <span>
            <span style={{ color: "var(--color-text-muted)" }}>{t("topbar.orbit")} </span>
            <span style={{ color: "var(--color-text-primary)" }}>
              #{formatOrbitNumber(orbital.revolutionNumber)}
            </span>
          </span>
        </div>
      )}

      {/* TDRS signal status — hidden on mobile */}
      {orbital && (() => {
        const regions = regionVisibility(orbital.lon, orbital.altitude);
        const inView = regions.filter((r) => r.inView).length;
        const hasSignal = inView > 0;
        return (
          <span
            className="topbar-metrics"
            style={{ display: "flex", alignItems: "center", gap: 4, cursor: "help" }}
            title={`TDRS coverage: ${inView} of 3 regions in view. ${hasSignal ? "Signal active." : "Loss of signal."}`}
          >
            <span style={{ color: "var(--color-text-muted)" }}>📡</span>
            <span style={{
              color: hasSignal ? "var(--color-accent-green)" : "var(--color-accent-red)",
              fontWeight: 600,
            }}>
              {hasSignal ? `${inView}/3` : "LOS"}
            </span>
          </span>
        );
      })()}

      {/* Right side */}
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexShrink: 0 }}>
        {orbital && (
          <span className="topbar-metrics">
            <span style={{ color: "var(--color-text-muted)" }}>{t("topbar.period")} </span>
            <span style={{ color: "var(--color-text-primary)" }}>
              {formatPeriod(orbital.period)}
            </span>
          </span>
        )}
        {isDelayed && (
          <span style={{ color: "var(--color-accent-orange)", fontWeight: 700 }}>
            DELAYED
          </span>
        )}
        <span
          onClick={() => setClockFormat(clockFormat === "utc" ? "local" : "utc")}
          style={{
            color: "var(--color-accent-cyan)",
            letterSpacing: "0.05em",
            cursor: "pointer",
            userSelect: "none",
          }}
          title={`${isReplay ? `${t("topbar.replayClock")}. ` : ""}Click to switch to ${clockFormat === "utc" ? "local" : "UTC"} time`}
        >
          {timeStr} {clockLabel}
        </span>
      </div>

      <CrewModal isOpen={crewOpen} onClose={() => setCrewOpen(false)} crew={crew} />
    </div>
  );
}

export const TopBar = memo(TopBarInner);
