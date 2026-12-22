"use client";

import { useState, useEffect } from "react";
import PanelFrame from "@/components/shared/PanelFrame";
import type { ActivityType, TimelineActivity } from "@/lib/types";
import { buildDayTimeline, utcDayStart } from "@/lib/timeline";
import { useLocale } from "@/context/LocaleContext";
import { useTime } from "@/context/TimeContext";

const ACTIVITY_COLORS: Record<ActivityType, string> = {
  sleep: "var(--color-activity-sleep)",
  science: "var(--color-activity-science)",
  exercise: "var(--color-activity-exercise)",
  meal: "var(--color-activity-meal)",
  eva: "var(--color-activity-eva)",
  maneuver: "var(--color-activity-maneuver)",
  dpc: "#5c8a8a",
  "off-duty": "var(--color-activity-off-duty)",
  other: "#4a5568",
};

const DAY_MS = 24 * 60 * 60 * 1000;

export default function TimelinePanel() {
  const { t } = useLocale();
  // dayStart/activities are populated client-side (the ISS day is GMT-based and
  // Date.now() in render would risk a hydration mismatch), so SSR renders an
  // empty axis that fills in immediately on mount.
  const { mode, getCurrentTime } = useTime();
  const replaying = mode === "SIM";
  const [dayStart, setDayStart] = useState<number | null>(null);
  const [activities, setActivities] = useState<TimelineActivity[]>([]);
  // The dashboard clock (the replay time during replay), read on an interval.
  const [nowMs, setNowMs] = useState<number | null>(null);

  // Follow the dashboard clock. Replay can run at up to 100x, so it is read
  // every second there; live, the marker only needs to move every 30 seconds.
  useEffect(() => {
    const read = () => setNowMs(getCurrentTime().getTime());
    const first = setTimeout(read, 0);
    const id = setInterval(read, replaying ? 1000 : 30_000);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, [replaying, getCurrentTime]);

  // The GMT day the dashboard clock is in: today when live, the replayed day in replay.
  const viewDay = nowMs === null ? null : utcDayStart(nowMs);

  // Load that day's timeline (representative GMT routine + real scheduled
  // events) and refresh every 5 minutes so it stays current as events change.
  useEffect(() => {
    if (viewDay === null) return;
    let cancelled = false;

    const applyFallback = () => {
      if (cancelled) return;
      setDayStart(viewDay);
      setActivities(buildDayTimeline(viewDay, []));
    };

    // Live, the server decides which day it is. In replay the day is asked for.
    const url = replaying
      ? `/api/timeline?timestamp=${encodeURIComponent(new Date(viewDay).toISOString())}`
      : "/api/timeline";

    function load() {
      fetch(url)
        .then((r) => (r.ok ? r.json() : null))
        .then((data: { dayStart: number; activities: TimelineActivity[] } | null) => {
          if (cancelled) return;
          if (data?.activities?.length && typeof data.dayStart === "number") {
            setDayStart(data.dayStart);
            setActivities(data.activities);
          } else {
            applyFallback();
          }
        })
        .catch(applyFallback);
    }

    load();
    const id = setInterval(load, 5 * 60 * 1000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [replaying, viewDay]);

  // NOW marker (client-only): where the dashboard clock sits in the day shown.
  const frac = dayStart === null || nowMs === null ? null : (nowMs - dayStart) / DAY_MS;
  const nowFrac = frac !== null && frac >= 0 && frac <= 1 ? frac : null;

  const hourLabels = [0, 4, 8, 12, 16, 20, 24];

  return (
    <PanelFrame
      title={t("panels.crewTimeline").toUpperCase()}
      icon="📅"
      accentColor="var(--color-accent-purple)"
      headerRight={
        <span style={{ fontSize: 8, color: "var(--color-text-muted)", letterSpacing: "0.1em" }}>
          GMT
        </span>
      }
    >
      {/* Hour labels (GMT) */}
      <div
        style={{
          position: "relative",
          display: "flex",
          justifyContent: "space-between",
          marginBottom: 2,
        }}
      >
        {hourLabels.map((h) => (
          <span key={h} style={{ color: "var(--color-text-muted)", fontSize: 8 }}>
            {String(h).padStart(2, "0")}:00
          </span>
        ))}
      </div>

      {/* Timeline bar */}
      <div
        style={{
          position: "relative",
          height: 20,
          borderRadius: 3,
          overflow: "hidden",
          background: "var(--color-bg-secondary)",
          border: "1px solid var(--color-border-subtle)",
        }}
      >
        {dayStart != null &&
          activities.map((act, i) => {
            const leftFrac = (act.startTime - dayStart) / DAY_MS;
            const widthFrac = (act.endTime - act.startTime) / DAY_MS;
            if (leftFrac >= 1 || leftFrac + widthFrac <= 0 || widthFrac <= 0) return null;
            const clampedLeft = Math.max(0, leftFrac);
            const clampedWidth = Math.min(1, leftFrac + widthFrac) - clampedLeft;
            return (
              <div
                key={i}
                title={act.name}
                style={{
                  position: "absolute",
                  top: 0,
                  bottom: 0,
                  left: `${clampedLeft * 100}%`,
                  width: `${clampedWidth * 100}%`,
                  background: ACTIVITY_COLORS[act.type],
                  opacity: 0.85,
                }}
              />
            );
          })}

        {/* NOW marker (client-only to avoid hydration mismatch) */}
        {nowFrac !== null && (
          <div
            style={{
              position: "absolute",
              top: 0,
              bottom: 0,
              left: `${nowFrac * 100}%`,
              width: 2,
              background: "#fff",
              boxShadow: "0 0 4px rgba(255,255,255,0.8)",
              zIndex: 2,
            }}
          />
        )}
      </div>

      {/* Legend */}
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: "4px 10px",
          marginTop: 6,
        }}
      >
        {(
          [
            ["sleep", t("timeline.sleep")],
            ["science", t("timeline.science")],
            ["exercise", t("timeline.exercise")],
            ["meal", t("timeline.meal")],
            ["eva", t("timeline.eva")],
          ] as [ActivityType, string][]
        ).map(([type, label]) => (
          <div key={type} style={{ display: "flex", alignItems: "center", gap: 3 }}>
            <span
              style={{
                display: "inline-block",
                width: 8,
                height: 8,
                borderRadius: 2,
                background: ACTIVITY_COLORS[type],
              }}
            />
            <span style={{ color: "var(--color-text-muted)", fontSize: 8 }}>{label}</span>
          </div>
        ))}
      </div>

      {/* Honest provenance note: routine is representative; events are real. */}
      <div style={{ color: "var(--color-text-muted)", fontSize: 8, marginTop: 4, fontStyle: "italic" }}>
        {t("timeline.routineNote")}
      </div>
    </PanelFrame>
  );
}
