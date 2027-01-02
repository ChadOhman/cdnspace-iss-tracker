"use client";

import { useEffect, useState } from "react";
import Modal from "@/components/shared/Modal";
import { useUnits } from "@/context/UnitsContext";
import { compassPoint, formatAzimuth, formatSpan, passCountdown, passPhase, visibilityWords } from "@/lib/pass-format";
import { passDetailUrl, roundPassCoord } from "@/lib/pass-settings";
import type { PassDetail, PassPrediction, PassSample, PassVisibility } from "@/lib/types";

interface PassDetailModalProps {
  /** The pass to show. Null keeps the window closed. */
  pass: PassPrediction | null;
  /** The place the pass list was made for. */
  observer: { lat: number; lon: number } | null;
  /** The lowest elevation the pass list was made with, in degrees. */
  minElev: number;
  onClose: () => void;
}

type Load =
  | { status: "loading" }
  | { status: "ready"; detail: PassDetail }
  | { status: "error"; message: string };

const MONO = "var(--font-jetbrains-mono), monospace";

const QUALITY_STYLE: Record<string, { color: string; background: string }> = {
  bright: { color: "var(--color-accent-yellow)", background: "rgba(255,214,0,0.15)" },
  good: { color: "var(--color-accent-green)", background: "rgba(0,255,136,0.1)" },
};
const QUALITY_DEFAULT = { color: "var(--color-text-muted)", background: "rgba(148,173,196,0.1)" };

const VERDICT: Record<PassVisibility, { color: string; background: string; border: string }> = {
  visible: {
    color: "var(--color-accent-green)",
    background: "rgba(0,255,136,0.07)",
    border: "rgba(0,255,136,0.3)",
  },
  twilight: {
    color: "var(--color-accent-yellow)",
    background: "rgba(255,214,0,0.06)",
    border: "rgba(255,214,0,0.28)",
  },
  daylight: {
    color: "var(--color-text-secondary)",
    background: "rgba(148,173,196,0.07)",
    border: "rgba(148,173,196,0.25)",
  },
  shadow: {
    color: "var(--color-text-secondary)",
    background: "rgba(148,173,196,0.07)",
    border: "rgba(148,173,196,0.25)",
  },
};

const SKY_LABEL = { dark: "dark sky", twilight: "twilight", daylight: "daylight" } as const;

function formatDay(ts: number): string {
  return new Date(ts).toLocaleString(undefined, {
    weekday: "short", month: "short", day: "numeric",
    hour: "2-digit", minute: "2-digit",
  });
}

function formatClock(ts: number): string {
  return new Date(ts).toLocaleTimeString(undefined, {
    hour: "2-digit", minute: "2-digit", second: "2-digit",
  });
}

/** Where in the sky a sample is, such as "38° up in the SE". */
function whereInSky(s: PassSample): string {
  return `${Math.round(s.el)}° up in the ${compassPoint(s.az)}`;
}

/** Why the pass can or cannot be seen, in a sentence or two. */
function verdictText(detail: PassDetail): string {
  const sun = Math.abs(detail.sunElevation).toFixed(0);
  switch (detail.visibility) {
    case "shadow":
      // It can be lit near the horizon, below the part that is listed.
      return detail.shadowEntry || detail.shadowExit
        ? `The station is in Earth's shadow all the time it is above ${detail.minElevation}°, so no sunlight reaches it to be seen by.`
        : "The station is in Earth's shadow for the whole pass, so no sunlight reaches it to be seen by.";
    case "daylight":
      return `The Sun is up where you are (${sun}° above the horizon), so the station is lost in the daytime sky.`;
    case "twilight":
      return `The station is in sunlight, but the Sun is only ${sun}° below your horizon and the sky is still bright. A high pass can still show.`;
    case "visible": {
      const { start, end } = detail;
      const listed = detail.samples.filter((s) => s.t >= start.t && s.t <= end.t);
      const lit = listed.filter((s) => s.sunlit);
      const parts = [
        lit.length === listed.length
          ? "The sky is dark and the station is in sunlight for the whole pass."
          : // Each sample stands for one step of the path.
            `The sky is dark, and the station is in sunlight for ${formatSpan(lit.length * detail.stepSeconds * 1000)} of the pass.`,
        "It needs a clear sky.",
      ];
      if (detail.shadowExit) {
        parts.push(`It appears at ${formatClock(detail.shadowExit.t)}, ${whereInSky(detail.shadowExit)}, as it leaves Earth's shadow.`);
      }
      if (detail.shadowEntry) {
        parts.push(`It fades out at ${formatClock(detail.shadowEntry.t)}, ${whereInSky(detail.shadowEntry)}, as it enters Earth's shadow.`);
      }
      return parts.join(" ");
    }
  }
}

interface TimelineEvent {
  label: string;
  sample: PassSample;
  highlight?: boolean;
}

/** Everything that happens in the pass, in order. */
function timelineOf(detail: PassDetail): TimelineEvent[] {
  const { samples, start, peak, end, minElevation } = detail;
  const first = samples[0];
  const last = samples[samples.length - 1];
  const events: TimelineEvent[] = [];
  if (first.t < start.t) events.push({ label: "Clears the horizon", sample: first });
  events.push({ label: `Rises above ${minElevation}°`, sample: start });
  if (detail.shadowExit) events.push({ label: "Leaves Earth's shadow", sample: detail.shadowExit });
  events.push({ label: "Highest point", sample: peak, highlight: true });
  if (detail.shadowEntry) events.push({ label: "Enters Earth's shadow", sample: detail.shadowEntry });
  events.push({ label: `Drops below ${minElevation}°`, sample: end });
  if (last.t > end.t) events.push({ label: "Reaches the horizon", sample: last });
  // Sorting keeps the order above for events at the same moment.
  return events.sort((a, b) => a.sample.t - b.sample.t);
}

// ── Sky chart ────────────────────────────────────────────────────────────────

const CHART_SIZE = 260;
const CHART_CENTRE = CHART_SIZE / 2;
const CHART_RADIUS = 100;

/**
 * A point of the sky on the chart. The chart is the sky as seen lying on your
 * back: the zenith in the middle, the horizon at the rim, north at the top
 * and east on the left.
 */
function skyPoint(az: number, el: number): { x: number; y: number } {
  const r = (CHART_RADIUS * (90 - Math.max(0, el))) / 90;
  const a = (az * Math.PI) / 180;
  return { x: CHART_CENTRE - r * Math.sin(a), y: CHART_CENTRE - r * Math.cos(a) };
}

/** The path as runs of samples that are all sunlit or all in shadow. */
function sunlitRuns(samples: PassSample[]): { sunlit: boolean; points: string }[] {
  const runs: { sunlit: boolean; samples: PassSample[] }[] = [];
  for (const s of samples) {
    const run = runs[runs.length - 1];
    if (run && run.sunlit === s.sunlit) {
      run.samples.push(s);
    } else {
      // A new run starts from the last point of the one before, so the line has no gap.
      const joined = run ? [run.samples[run.samples.length - 1], s] : [s];
      runs.push({ sunlit: s.sunlit, samples: joined });
    }
  }
  return runs.map((run) => ({
    sunlit: run.sunlit,
    points: run.samples
      .map((s) => {
        const p = skyPoint(s.az, s.el);
        return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
      })
      .join(" "),
  }));
}

function SkyChart({ detail }: { detail: PassDetail }) {
  const { samples, peak, minElevation } = detail;
  const first = skyPoint(samples[0].az, samples[0].el);
  const last = skyPoint(samples[samples.length - 1].az, samples[samples.length - 1].el);
  const top = skyPoint(peak.az, peak.el);
  const ring = (el: number) => (CHART_RADIUS * (90 - el)) / 90;
  const grid = "rgba(148,173,196,0.22)";
  const cardinal = { fill: "var(--color-text-muted)", fontSize: 11, fontFamily: MONO } as const;

  return (
    <svg
      viewBox={`0 0 ${CHART_SIZE} ${CHART_SIZE}`}
      role="img"
      aria-label={
        `Sky chart: the station rises in the ${compassPoint(samples[0].az)}, ` +
        `peaks ${Math.round(peak.el)}° up in the ${compassPoint(peak.az)} ` +
        `and sets in the ${compassPoint(samples[samples.length - 1].az)}.`
      }
      style={{ width: "100%", maxWidth: CHART_SIZE, height: "auto", display: "block", margin: "0 auto" }}
    >
      <circle cx={CHART_CENTRE} cy={CHART_CENTRE} r={CHART_RADIUS} fill="rgba(0,229,255,0.03)" stroke="rgba(148,173,196,0.45)" />
      {[30, 60].map((el) => (
        <circle key={el} cx={CHART_CENTRE} cy={CHART_CENTRE} r={ring(el)} fill="none" stroke={grid} />
      ))}
      <line x1={CHART_CENTRE} y1={CHART_CENTRE - CHART_RADIUS} x2={CHART_CENTRE} y2={CHART_CENTRE + CHART_RADIUS} stroke={grid} />
      <line x1={CHART_CENTRE - CHART_RADIUS} y1={CHART_CENTRE} x2={CHART_CENTRE + CHART_RADIUS} y2={CHART_CENTRE} stroke={grid} />
      {minElevation > 0 && (
        <circle
          cx={CHART_CENTRE} cy={CHART_CENTRE} r={ring(minElevation)}
          fill="none" stroke="rgba(0,229,255,0.4)" strokeDasharray="2 4"
        />
      )}
      {[30, 60].map((el) => (
        <text key={el} x={CHART_CENTRE + 3} y={CHART_CENTRE - ring(el) + 10} fill="rgba(148,173,196,0.7)" fontSize={8} fontFamily={MONO}>
          {el}°
        </text>
      ))}

      <text x={CHART_CENTRE} y={CHART_CENTRE - CHART_RADIUS - 8} textAnchor="middle" {...cardinal}>N</text>
      <text x={CHART_CENTRE} y={CHART_CENTRE + CHART_RADIUS + 17} textAnchor="middle" {...cardinal}>S</text>
      <text x={CHART_CENTRE - CHART_RADIUS - 8} y={CHART_CENTRE + 4} textAnchor="end" {...cardinal}>E</text>
      <text x={CHART_CENTRE + CHART_RADIUS + 8} y={CHART_CENTRE + 4} textAnchor="start" {...cardinal}>W</text>

      {sunlitRuns(samples).map((run, i) => (
        <polyline
          key={i}
          points={run.points}
          fill="none"
          stroke={run.sunlit ? "var(--color-accent-yellow)" : "var(--color-text-muted)"}
          strokeWidth={run.sunlit ? 2.5 : 1.5}
          strokeDasharray={run.sunlit ? undefined : "3 4"}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ))}

      <circle cx={first.x} cy={first.y} r={4} fill="var(--color-accent-green)" stroke="#0a0e14" />
      <circle cx={last.x} cy={last.y} r={4} fill="var(--color-accent-orange)" stroke="#0a0e14" />
      <circle cx={top.x} cy={top.y} r={4.5} fill="#ffffff" stroke="#0a0e14" />
    </svg>
  );
}

function LegendDot({ color, label }: { color: string; label: string }) {
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
      <span style={{ width: 7, height: 7, borderRadius: "50%", background: color, display: "inline-block" }} />
      {label}
    </span>
  );
}

function LegendLine({ color, dashed, label }: { color: string; dashed?: boolean; label: string }) {
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
      <span style={{ width: 14, borderTop: `2px ${dashed ? "dashed" : "solid"} ${color}`, display: "inline-block" }} />
      {label}
    </span>
  );
}

// ── Small parts ──────────────────────────────────────────────────────────────

function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div>
      <div style={{ color: "var(--color-text-muted)", fontSize: 10, letterSpacing: "0.06em" }}>{label}</div>
      <div style={{ color: "var(--color-text-primary)", fontSize: 14, fontVariantNumeric: "tabular-nums" }}>{value}</div>
      {note && <div style={{ color: "var(--color-text-muted)", fontSize: 10 }}>{note}</div>}
    </div>
  );
}

function TimelineRow({ label, time, detail, highlight }: {
  label: string;
  time: string;
  detail: string;
  highlight?: boolean;
}) {
  return (
    <li
      style={{
        display: "flex",
        justifyContent: "space-between",
        alignItems: "baseline",
        gap: 12,
        padding: "6px 0",
        borderBottom: "1px solid var(--color-border-subtle)",
      }}
    >
      <span style={{ minWidth: 0 }}>
        <span style={{ display: "block", fontSize: 12, color: highlight ? "var(--color-accent-cyan)" : "var(--color-text-primary)" }}>
          {label}
        </span>
        <span style={{ display: "block", fontSize: 10, color: "var(--color-text-muted)", marginTop: 1 }}>
          {detail}
        </span>
      </span>
      <span style={{ fontSize: 12, color: "var(--color-text-primary)", fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>
        {time}
      </span>
    </li>
  );
}

// ── The window ───────────────────────────────────────────────────────────────

function PassDetailBody({ pass, observer, minElev }: {
  pass: PassPrediction;
  observer: { lat: number; lon: number };
  minElev: number;
}) {
  const { distance } = useUnits();
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [now, setNow] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    // passDetailUrl rounds the place, as the list does.
    fetch(passDetailUrl(observer.lat, observer.lon, pass, minElev))
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json() as Promise<PassDetail>;
      })
      .then((detail) => { if (!cancelled) setLoad({ status: "ready", detail }); })
      .catch((e: Error) => { if (!cancelled) setLoad({ status: "error", message: e.message }); });
    return () => { cancelled = true; };
  }, [observer.lat, observer.lon, pass, minElev]);

  useEffect(() => {
    const read = () => setNow(Date.now());
    const first = setTimeout(read, 0);
    const id = setInterval(read, 1000);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, []);

  const detail = load.status === "ready" ? load.detail : null;
  const riseTime = detail?.start.t ?? pass.riseTime;
  const setTime = detail?.end.t ?? pass.setTime;
  const phase = now === null ? null : passPhase(now, riseTime, setTime);
  const quality = QUALITY_STYLE[pass.quality] ?? QUALITY_DEFAULT;
  const km = (value: number) => {
    const d = distance(value);
    return `${Math.round(d.value).toLocaleString()} ${d.unit}`;
  };
  const describe = (s: PassSample) => `${Math.round(s.el)}° up · ${formatAzimuth(s.az)} · ${km(s.rangeKm)}`;
  const verdict = detail ? VERDICT[detail.visibility] : null;
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

  return (
    <div style={{ fontFamily: MONO, display: "flex", flexDirection: "column", gap: 14 }}>
      {/* Countdown and the list's rating */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
        <span
          aria-live="off"
          style={{
            fontSize: 13,
            color: phase === "underway" ? "var(--color-accent-green)" : "var(--color-accent-cyan)",
            fontVariantNumeric: "tabular-nums",
          }}
        >
          {now === null ? "\u00a0" : passCountdown(now, riseTime, setTime)}
        </span>
        <span
          title="The list's rating, from peak elevation and estimated brightness. It does not check daylight or Earth's shadow."
          style={{ fontSize: 10, letterSpacing: "0.06em", padding: "2px 6px", borderRadius: 2, ...quality }}
        >
          {pass.quality.toUpperCase()}
        </span>
      </div>

      {/* Can it be seen? */}
      <div
        style={{
          border: `1px solid ${verdict?.border ?? "var(--color-border-subtle)"}`,
          background: verdict?.background ?? "rgba(255,255,255,0.02)",
          borderRadius: 4,
          padding: "8px 10px",
        }}
      >
        {detail && verdict ? (
          <>
            <div style={{ fontSize: 12, fontWeight: 700, letterSpacing: "0.08em", color: verdict.color }}>
              {visibilityWords(detail.visibility).headline.toUpperCase()}
            </div>
            <div style={{ fontSize: 11, lineHeight: 1.6, color: "var(--color-text-secondary)", marginTop: 3 }}>
              {verdictText(detail)}
            </div>
          </>
        ) : load.status === "error" ? (
          <div style={{ fontSize: 11, color: "var(--color-accent-red)" }}>
            The sky path could not be loaded ({load.message}). The figures below are from the pass list.
          </div>
        ) : (
          <div style={{ fontSize: 11, color: "var(--color-text-muted)" }}>Checking sunlight and the sky path…</div>
        )}
      </div>

      {/* Sky chart beside the timeline; one under the other on a narrow screen */}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 16, alignItems: "flex-start" }}>
        {detail && (
          <div style={{ flex: "1 1 220px", minWidth: 0 }}>
            <SkyChart detail={detail} />
            <div
              style={{
                display: "flex", flexWrap: "wrap", justifyContent: "center", gap: "4px 10px",
                fontSize: 10, color: "var(--color-text-muted)", marginTop: 6,
              }}
            >
              <LegendDot color="var(--color-accent-green)" label="Rise" />
              <LegendDot color="#ffffff" label="Highest" />
              <LegendDot color="var(--color-accent-orange)" label="Set" />
              <LegendLine color="var(--color-accent-yellow)" label="Sunlit" />
              <LegendLine color="var(--color-text-muted)" dashed label="In shadow" />
            </div>
            <div style={{ fontSize: 10, color: "var(--color-text-muted)", textAlign: "center", marginTop: 4 }}>
              Looking up: north at the top, east on the left.
            </div>
          </div>
        )}

        <ul style={{ flex: "1 1 260px", minWidth: 0, listStyle: "none", margin: 0, padding: 0 }}>
          {detail ? (
            timelineOf(detail).map((event) => (
              <TimelineRow
                key={event.label}
                label={event.label}
                time={formatClock(event.sample.t)}
                detail={describe(event.sample)}
                highlight={event.highlight}
              />
            ))
          ) : (
            <>
              <TimelineRow label={`Rises above ${minElev}°`} time={formatClock(pass.riseTime)} detail={formatAzimuth(pass.riseAzimuth)} />
              <TimelineRow label="Highest point" time={formatClock(pass.maxTime)} detail={`${Math.round(pass.maxElevation)}° up`} highlight />
              <TimelineRow label={`Drops below ${minElev}°`} time={formatClock(pass.setTime)} detail={formatAzimuth(pass.setAzimuth)} />
            </>
          )}
        </ul>
      </div>

      {/* Figures */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))", gap: "10px 14px" }}>
        <Stat
          label="MAX ELEVATION"
          value={`${(detail?.peak.el ?? pass.maxElevation).toFixed(0)}°`}
          note={detail ? `in the ${compassPoint(detail.peak.az)}` : undefined}
        />
        <Stat label={`ABOVE ${detail?.minElevation ?? minElev}°`} value={formatSpan(setTime - riseTime)} />
        {detail && (
          <Stat
            label="ABOVE HORIZON"
            value={formatSpan(detail.samples[detail.samples.length - 1].t - detail.samples[0].t)}
          />
        )}
        {detail && (
          <Stat label="CLOSEST" value={km(Math.min(...detail.samples.map((s) => s.rangeKm)))} />
        )}
        <Stat label="EST. MAGNITUDE" value={pass.magnitude.toFixed(1)} note="if sunlit" />
        {detail && (
          <Stat
            label="SUN AT YOUR PLACE"
            value={`${detail.sunElevation.toFixed(0)}°`}
            note={SKY_LABEL[detail.sky]}
          />
        )}
      </div>

      {/* What the numbers rest on */}
      <div
        style={{
          borderTop: "1px solid var(--color-border-subtle)",
          paddingTop: 8,
          fontSize: 10,
          lineHeight: 1.6,
          color: "var(--color-text-muted)",
        }}
      >
        <div>
          Times are local ({timeZone}), for {roundPassCoord(observer.lat)}°, {roundPassCoord(observer.lon)}° at sea
          level with an open horizon.
        </div>
        {detail && (
          <div>
            Predicted from orbital elements dated{" "}
            {new Date(detail.tleEpoch).toLocaleString(undefined, {
              month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", timeZoneName: "short",
            })}
            . Times move as newer elements arrive, most after the station changes its orbit.
          </div>
        )}
        <div>
          Magnitude is a rough estimate from distance alone. It does not account for the Sun&apos;s angle, and it
          applies only while the station is sunlit.
        </div>
      </div>
    </div>
  );
}

export default function PassDetailModal({ pass, observer, minElev, onClose }: PassDetailModalProps) {
  return (
    <Modal
      title={pass ? `ISS PASS · ${formatDay(pass.riseTime)}` : "ISS PASS"}
      isOpen={pass !== null && observer !== null}
      onClose={onClose}
      maxWidth="720px"
    >
      {pass && observer && (
        <PassDetailBody key={pass.riseTime} pass={pass} observer={observer} minElev={minElev} />
      )}
    </Modal>
  );
}
