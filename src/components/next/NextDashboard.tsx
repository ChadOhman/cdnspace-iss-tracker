"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { LiveEventBar } from "@/components/LiveEventBar";
import { TelemetryAlertBar } from "@/components/TelemetryAlertBar";
import { BottomBar } from "@/components/BottomBar";
import CrewModal from "@/components/modals/CrewModal";
import Flag from "@/components/shared/Flag";
import Sparkline from "@/components/shared/Sparkline";
import { useTelemetryStream } from "@/hooks/useTelemetryStream";
import { useSimTelemetry } from "@/hooks/useSimTelemetry";
import { useBuildCheck } from "@/hooks/useBuildCheck";
import { useTime } from "@/context/TimeContext";
import { useEvent } from "@/context/EventContext";
import { useLocale } from "@/context/LocaleContext";
import { useUnits } from "@/context/UnitsContext";
import { regionVisibility } from "@/lib/tdrs";
import { formatOrbitNumber } from "@/lib/orbit-number";
import {
  daysBetween,
  formatCoords,
  formatDuration,
  formatPeriod,
  isStreamDelayed,
  kpLabelText,
  radiationRiskText,
} from "@/lib/next-format";
import { replayUpcomingEvents } from "@/lib/replay-view";
import { tileWords, type TileWords } from "@/lib/systems-summary";
import type { DockedSpacecraft, ISSTelemetry, OrbitalState } from "@/lib/types";
import {
  useGroundTrail,
  useHash,
  useNextPasses,
  useSampleTelemetry,
  useStationEvents,
  useStoredMinElev,
} from "./hooks";
import { useDashboardNow } from "@/hooks/useDashboardNow";
import { SystemsView } from "./SystemsView";

import OrbitalParamsPanel from "@/components/panels/OrbitalParamsPanel";
import SpaceWeatherPanel from "@/components/panels/SpaceWeatherPanel";
import PassPredictionPanel from "@/components/panels/PassPredictionPanel";
import LiveVideoPanel from "@/components/panels/LiveVideoPanel";
import TimelinePanel from "@/components/panels/TimelinePanel";
import EventBannerPanel from "@/components/panels/EventBannerPanel";
import CrewRosterPanel from "@/components/panels/CrewRosterPanel";
import AttitudePanel from "@/components/panels/AttitudePanel";
import UpcomingEventsPanel from "@/components/panels/UpcomingEventsPanel";
import DayNightPanel from "@/components/panels/DayNightPanel";
import TdrsPanel from "@/components/panels/TdrsPanel";
import DockingPortsPanel from "@/components/panels/DockingPortsPanel";
import { useHint } from "./SystemsParts";

// Leaflet needs the browser, so the map never renders on the server.
const GroundTrackPanel = dynamic(() => import("@/components/panels/GroundTrackPanel"), {
  ssr: false,
});

const VIEWS = ["overview", "orbit", "systems", "crew", "sky"] as const;
type View = (typeof VIEWS)[number];

const VIEW_LABEL: Record<View, string> = {
  overview: "next.tabOverview",
  orbit: "next.tabOrbit",
  systems: "next.tabSystems",
  crew: "next.tabCrew",
  sky: "next.tabSky",
};

function isView(value: string): value is View {
  return (VIEWS as readonly string[]).includes(value);
}

export function NextDashboard() {
  // The new layout scrolls the page itself, so there are no columns to restore.
  useBuildCheck([]);
  const { t, locale } = useLocale();
  const { mode, formatTime, formatDateTime, clockFormat, setClockFormat, clockLabel } = useTime();
  const replaying = mode === "SIM";
  const { activeEvent: contextEvent } = useEvent();
  const { distance, speed } = useUnits();
  // The replay time during replay, so everything counted "from now" follows it.
  const now = useDashboardNow();
  const hash = useHash();
  const view: View = isView(hash) ? hash : "overview";

  const liveStream = useTelemetryStream(mode === "LIVE");
  const { snapshot: simSnapshot, unavailable: replayUnavailable } = useSimTelemetry();
  // In replay, archived data stands in for the live stream (same as the classic dashboard).
  const stream =
    mode === "SIM" && simSnapshot
      ? {
          ...liveStream,
          orbital: simSnapshot.orbital,
          telemetry: simSnapshot.telemetry ?? liveStream.telemetry,
          solar: simSnapshot.solar ?? liveStream.solar,
          activeEvent: simSnapshot.activeEvent,
        }
      : liveStream;
  const { orbital, solar, crew, docking } = stream;
  // Development aid only; always null in a production build.
  const sampleTelemetry = useSampleTelemetry();
  const telemetry = sampleTelemetry ?? stream.telemetry;
  const activeEvent = stream.activeEvent ?? contextEvent;
  const telemetryPaused =
    !sampleTelemetry && mode === "LIVE" && (liveStream.telemetryStatus?.stale ?? false);

  // The same minimum elevation as the pass list on the Sky view, so the two agree.
  const passes = useNextPasses({ minElev: useStoredMinElev() });
  const events = useStationEvents();
  // One trail for every map on the page, kept while no map is shown.
  const trailRef = useGroundTrail(orbital);
  // The Upcoming lists follow the replay clock, like the "next event" card.
  const replayEvents = replayUpcomingEvents(replaying, simSnapshot);
  // A connection can stay open and stall, so "Live" alone would mislead.
  const streamDelayed = !replaying && stream.connected && isStreamDelayed(liveStream.lastUpdate, now);
  const [crewOpen, setCrewOpen] = useState(false);

  const crewMembers = crew?.crew ?? [];
  const nextPass = now === null ? undefined : passes.passes.find((p) => p.setTime > now);
  // In replay the events come from the archive as of the replay time, never from today's feed.
  const eventInProgress = activeEvent?.status === "active" ? activeEvent : null;
  const eventNow = replaying ? eventInProgress : (eventInProgress ?? events.active);
  const upcomingEvents = replaying ? (simSnapshot?.upcomingEvents ?? []) : events.upcoming;
  const eventNext = now === null ? undefined : upcomingEvents.find((e) => e.scheduledStart > now);

  let feed: { dot: string; label: string; hint?: string };
  if (mode === "SIM" && replayUnavailable)
    feed = { dot: "nx-dot-amber", label: t("next.feedReplayNoData"), hint: t("topbar.replayNoDataHint") };
  else if (mode === "SIM") feed = { dot: "nx-dot-accent", label: t("next.feedReplay"), hint: t("topbar.replayHint") };
  else if (stream.connected) feed = { dot: "nx-dot-green", label: t("next.feedLive") };
  else if (stream.reconnecting) feed = { dot: "nx-dot-amber", label: t("next.feedReconnecting") };
  else feed = { dot: "nx-dot-red", label: t("next.feedOffline") };

  const dist = (km: number, digits = 0) => {
    const d = distance(km);
    return { value: d.value.toLocaleString(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits }), unit: d.unit };
  };

  return (
    <>
      <header className="nx-header">
        <div className="nx-header-row">
          <div className="nx-brand">
            <h1 className="nx-title">ISS Tracker</h1>
            <span className="nx-badge nx-badge-alpha">Alpha</span>
            <span className="nx-badge nx-badge-preview">{t("next.preview")}</span>
            <span className="nx-pill" role="status" title={feed.hint}>
              <span className={`nx-dot ${feed.dot}`} />
              {feed.label}
            </span>
            {streamDelayed && (
              <span className="nx-pill nx-pill-warn" role="status" title={t("next.feedDelayedHint")}>
                <span className="nx-dot nx-dot-amber" />
                {t("next.feedDelayed")}
              </span>
            )}
            {telemetryPaused && (
              <span className="nx-pill nx-pill-warn">
                <span className="nx-dot nx-dot-amber" />
                {t("next.telemetryPaused")}
              </span>
            )}
            {stream.visitorCount > 0 && (
              <span className="nx-watching">
                <b>{stream.visitorCount.toLocaleString(locale)}</b> {t("next.watching")}
              </span>
            )}
          </div>
          <div className="nx-header-tools">
            <button
              type="button"
              className="nx-btn nx-btn-round"
              onClick={() => setCrewOpen(true)}
              aria-label={`${t("next.crewButtonLabel")} (${crewMembers.length})`}
            >
              <span className="nx-flags">
                {crewMembers.map((m, i) => (
                  <Flag key={`${m.name}-${i}`} code={m.nationality} size={14} />
                ))}
              </span>
              <span>
                {t("next.crewButton")}
                {crewMembers.length > 0 ? ` · ${crewMembers.length}` : ""}
              </span>
            </button>
            <button
              type="button"
              className="nx-clock"
              onClick={() => setClockFormat(clockFormat === "utc" ? "local" : "utc")}
              title={mode === "SIM" ? `${t("next.replayClock")}. ${t("next.clockToggle")}` : t("next.clockToggle")}
            >
              {/* In replay the clock shows the replay time, with its date: it can be days back. */}
              {now === null ? "--:--:--" : replaying ? formatDateTime(new Date(now)) : formatTime(new Date(now))}{" "}
              {clockLabel}
            </button>
            <Link href="/next/display" className="nx-btn nx-wide-only">
              {t("display.open")}
            </Link>
            <Link href="/" className="nx-btn">
              {t("next.classic")}
            </Link>
          </div>
        </div>
        <nav className="nx-tabs" aria-label={t("next.views")}>
          {VIEWS.map((v) => (
            <a key={v} href={`#${v}`} className="nx-tab" aria-current={v === view ? "page" : undefined}>
              {t(VIEW_LABEL[v])}
            </a>
          ))}
        </nav>
      </header>

      {sampleTelemetry && <div className="nx-sample">{t("sys.sampleBanner")}</div>}
      <LiveEventBar event={activeEvent} />
      {mode === "LIVE" && <TelemetryAlertBar status={liveStream.telemetryStatus} />}

      {view === "overview" && (
        <>
          <section className="nx-now" aria-label={t("next.rightNow")}>
            <div className="nx-card nx-now-card">
              <span className="nx-label">{t("next.where")}</span>
              {orbital ? (
                <>
                  <span className="nx-now-big nx-mono">{formatCoords(orbital.lat, orbital.lon, locale)}</span>
                  <span className="nx-sub">
                    {dist(orbital.altitude).value} {dist(orbital.altitude).unit} {t("next.up")} ·{" "}
                    {Math.round(speed(orbital.speedKmH).value).toLocaleString(locale)} {speed(orbital.speedKmH).unit}
                  </span>
                </>
              ) : (
                <span className="nx-sub">{t("next.waiting")}</span>
              )}
            </div>

            <div className="nx-card nx-now-card">
              <span className="nx-label">{t("next.light")}</span>
              {orbital ? (
                <>
                  <span className={`nx-now-big${orbital.isInSunlight ? " nx-amber" : ""}`}>
                    {orbital.isInSunlight ? t("next.inDaylight") : t("next.inShadow")}
                  </span>
                  <span className="nx-sub">
                    {orbital.isInSunlight && orbital.sunsetIn !== null && (
                      <>
                        {t("next.sunsetIn")} <span className="nx-num">{formatDuration(orbital.sunsetIn, locale)}</span>
                      </>
                    )}
                    {!orbital.isInSunlight && orbital.sunriseIn !== null && (
                      <>
                        {t("next.sunriseIn")} <span className="nx-num">{formatDuration(orbital.sunriseIn, locale)}</span>
                      </>
                    )}
                  </span>
                </>
              ) : (
                <span className="nx-sub">{t("next.waiting")}</span>
              )}
            </div>

            <div className="nx-card nx-now-card">
              <span className="nx-label">{t("next.nextPass")}</span>
              {/* Passes are predicted from today's orbit, so there are none to show for a past time. */}
              {replaying && <span className="nx-sub">{t("next.passReplay")}</span>}
              {!replaying && passes.status === "idle" && (
                <button type="button" className="nx-link-btn" onClick={passes.locate}>
                  {t("next.useLocation")}
                </button>
              )}
              {!replaying && passes.status === "locating" && <span className="nx-sub">{t("next.locating")}</span>}
              {!replaying && passes.status === "denied" && <span className="nx-sub">{t("next.locationDenied")}</span>}
              {!replaying && passes.status === "error" && <span className="nx-sub">{t("next.passError")}</span>}
              {!replaying &&
                passes.status === "ready" &&
                (nextPass && now !== null ? (
                  <>
                    <span className="nx-now-big">
                      {new Date(nextPass.riseTime).toLocaleString(locale, {
                        weekday: "short",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                    <span className="nx-sub">
                      {nextPass.riseTime > now && (
                        <>
                          {t("next.passIn")}{" "}
                          <span className="nx-num">{formatDuration((nextPass.riseTime - now) / 1000, locale)}</span> ·{" "}
                        </>
                      )}
                      {Math.round(nextPass.maxElevation)}° {t("next.passMax")} · <a href="#sky">{t("next.passAll")}</a>
                    </span>
                  </>
                ) : (
                  <span className="nx-sub">{t("next.noPass")}</span>
                ))}
            </div>

            <div className="nx-card nx-now-card">
              <span className="nx-label">{t("next.aboard")}</span>
              {crew ? (
                <>
                  <span className="nx-now-big">
                    {crewMembers.length} {t("next.crewCount")}
                  </span>
                  <span className="nx-sub">
                    {t("next.expedition")} {crew.expedition}
                    {docking ? ` · ${docking.length} ${t("next.vehiclesDocked")}` : ""}
                  </span>
                </>
              ) : (
                <span className="nx-sub">{t("next.waiting")}</span>
              )}
            </div>

            <div className="nx-card nx-now-card">
              <span className="nx-label">{eventNow ? t("next.happeningNow") : t("next.nextEvent")}</span>
              {eventNow ? (
                <span className="nx-now-big">{eventNow.title}</span>
              ) : eventNext && now !== null ? (
                <>
                  <span className="nx-now-big">{eventNext.title}</span>
                  <span className="nx-sub">
                    {t("next.passIn")}{" "}
                    <span className="nx-num">{formatDuration((eventNext.scheduledStart - now) / 1000, locale)}</span>
                  </span>
                </>
              ) : (
                <span className="nx-sub">
                  {replaying
                    ? simSnapshot
                      ? t("next.noEvent")
                      : "—"
                    : !events.loaded
                      ? t("next.waiting")
                      : events.failed
                        ? t("next.eventsError")
                        : t("next.noEvent")}
                </span>
              )}
            </div>

            <div className="nx-card nx-now-card">
              <span className="nx-label">{t("next.spaceWeather")}</span>
              {solar ? (
                <>
                  <span className="nx-now-big">
                    Kp {solar.kpIndex} · {kpLabelText(solar.kpLabel, t)}
                  </span>
                  <span className="nx-sub">
                    {t("next.xray")} {solar.xrayClass} · {t("next.radiationRisk")}
                    {t("next.colon")} {radiationRiskText(solar.radiationRisk, t, locale)}
                  </span>
                </>
              ) : (
                <span className="nx-sub">{t("next.waiting")}</span>
              )}
            </div>
          </section>

          <div className="nx-main">
            <section className="nx-card nx-map-card" aria-label={t("next.groundTrack")}>
              <div className="nx-row-between">
                <h2 className="nx-h2">{t("next.groundTrack")}</h2>
                <Link href="/track">{t("next.fullMap")} ↗</Link>
              </div>
              <GroundTrackPanel orbital={orbital} bare trailRef={trailRef} />
              {orbital && <OrbitStats orbital={orbital} />}
              <p className="nx-footnote">{t("orbital.apsisNote")}</p>
            </section>

            <div className="nx-rail">
              <LiveVideoPanel />
              <div className="nx-timeline">
                <TimelinePanel />
              </div>
              <UpcomingEventsPanel replayEvents={replayEvents} />
            </div>
          </div>

          <section className="nx-card nx-col" aria-label={t("next.station")}>
            <h2 className="nx-h2">{t("next.station")}</h2>
            <div className="nx-station">
              <div className="nx-col">
                <h3 className="nx-h3">{t("next.docked")}</h3>
                {docking ? (
                  <DockedList docking={docking} now={now} />
                ) : (
                  <span className="nx-sub">{t("next.waiting")}</span>
                )}
              </div>
              <div className="nx-col">
                <div className="nx-row-between">
                  <h3 className="nx-h3">{t("next.systems")}</h3>
                  <a href="#systems">{t("next.allReadings")} →</a>
                </div>
                {(telemetryPaused || !telemetry) && (
                  <div className="nx-notice">
                    <span className="nx-notice-title">{t("next.systemsPaused")}</span>
                    <span className="nx-sub">{t("next.systemsPausedBody")}</span>
                  </div>
                )}
                <SystemTiles telemetry={telemetryPaused ? null : telemetry} orbital={orbital} />
              </div>
            </div>
          </section>
        </>
      )}

      {view === "orbit" && (
        <>
          <section className="nx-card nx-map-card" aria-label={t("next.groundTrack")}>
            <div className="nx-row-between">
              <h2 className="nx-h2">{t("next.groundTrack")}</h2>
              <Link href="/track">{t("next.fullMap")} ↗</Link>
            </div>
            <GroundTrackPanel orbital={orbital} bare trailRef={trailRef} />
          </section>
          <div className="nx-panels">
            <OrbitalParamsPanel orbital={orbital} telemetry={telemetry} />
            <DayNightPanel orbital={orbital} />
            <TdrsPanel orbital={orbital} />
            <AttitudePanel telemetry={telemetry} />
          </div>
        </>
      )}

      {view === "systems" && (telemetryPaused || !telemetry) && (
        <div className="nx-notice">
          <span className="nx-notice-title">{t("next.systemsPaused")}</span>
          <span className="nx-sub">{t("next.systemsPausedBody")}</span>
        </div>
      )}
      {view === "systems" && (
        <SystemsView telemetry={telemetryPaused ? null : telemetry} orbital={orbital} />
      )}

      {view === "crew" && (
        <div className="nx-panels">
          <CrewRosterPanel crew={crew} />
          <DockingPortsPanel docking={docking} />
          <TimelinePanel />
          <UpcomingEventsPanel replayEvents={replayEvents} />
          <EventBannerPanel event={activeEvent} />
        </div>
      )}

      {/* The pass list stays on the page while another view is shown: it holds the
          visitor's location and the timer behind pass alerts, and both would be
          lost if it were taken off the page. */}
      <div className="nx-panels" hidden={view !== "sky"}>
        <PassPredictionPanel />
        {view === "sky" && (
          <>
            <DayNightPanel orbital={orbital} />
            <SpaceWeatherPanel solar={solar} />
          </>
        )}
      </div>

      <footer className="nx-col">
        <div className="nx-footer">
          <BottomBar />
        </div>
        <p className="nx-preview-note">
          <span>{t("next.previewNote")}</span>
          <Link href="/">{t("next.classic")} →</Link>
        </p>
      </footer>

      <CrewModal isOpen={crewOpen} onClose={() => setCrewOpen(false)} crew={crew} />
    </>
  );
}

function OrbitStats({ orbital }: { orbital: OrbitalState }) {
  const { t, locale } = useLocale();
  const { distance, speed } = useUnits();
  const alt = distance(orbital.altitude);
  const spd = speed(orbital.speedKmH);
  const apo = distance(orbital.apoapsis);
  const peri = distance(orbital.periapsis);

  return (
    <dl className="nx-stats">
      <div className="nx-stat">
        <dt className="nx-label">{t("next.altitude")}</dt>
        <dd className="nx-stat-value" style={{ margin: 0, display: "flex", alignItems: "center", gap: 10 }}>
          <span>
            {alt.value.toFixed(1)} <small>{alt.unit}</small>
          </span>
          <Sparkline metric="altitude" hours={24} color="#4cc9f0" width={64} height={18} />
        </dd>
      </div>
      <Stat label={t("next.speed")} value={Math.round(spd.value).toLocaleString(locale)} unit={spd.unit} />
      <Stat label={t("next.period")} value={formatPeriod(orbital.period, locale)} />
      <Stat label={t("next.apoPeri")} value={`${apo.value.toFixed(0)} / ${peri.value.toFixed(0)}`} unit={apo.unit} />
      <Stat label={t("next.inclination")} value={`${orbital.inclination.toFixed(2)}°`} />
      <Stat label={t("next.beta")} value={`${orbital.betaAngle.toFixed(1)}°`} hint={t("next.betaHint")} />
      <Stat label={t("next.eccentricity")} value={orbital.eccentricity.toFixed(5)} />
      <Stat label={t("next.orbitNumber")} value={`#${formatOrbitNumber(orbital.revolutionNumber)}`} />
    </dl>
  );
}

function Stat({ label, value, unit, hint }: { label: string; value: string; unit?: string; hint?: string }) {
  const explain = useHint(hint, label);
  return (
    <div className="nx-stat">
      <dt className="nx-label">
        {label}
        {explain.button}
      </dt>
      <dd className="nx-stat-value" style={{ margin: 0 }}>
        {value} {unit && <small>{unit}</small>}
      </dd>
      {explain.panel && <dd style={{ margin: 0 }}>{explain.panel}</dd>}
    </div>
  );
}

export function DockedList({ docking, now }: { docking: DockedSpacecraft[]; now: number | null }) {
  const { t } = useLocale();
  return (
    <ul className="nx-vehicles">
      {docking.map((d) => (
        <li key={`${d.name}-${d.port}`} className="nx-vehicle">
          <Flag code={d.flagCode} size={16} />
          <span style={{ minWidth: 0 }}>
            <span className="nx-vehicle-name">{d.name}</span>
            <br />
            <span className="nx-sub">
              {d.port} · {d.type} · {d.operator}
            </span>
          </span>
          {now !== null && (
            <span className="nx-vehicle-days" title={t("next.dockedFor")}>
              {daysBetween(d.dockedAt, now)} {t("next.days")}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

/**
 * One glanceable reading per system. Relay coverage is worked out from the
 * orbit, so it stays live when NASA's telemetry feed is not sending data.
 */
export function SystemTiles({ telemetry, orbital }: { telemetry: ISSTelemetry | null; orbital: OrbitalState | null }) {
  const { t, locale } = useLocale();
  const { pressure, temperature } = useUnits();

  const relays = orbital ? regionVisibility(orbital.lon, orbital.altitude).filter((r) => r.inView).length : null;
  const tiles: { label: string; value: string; sub: string; alert?: boolean }[] = [];
  let words: TileWords | null = null;

  if (telemetry) {
    const p = pressure(telemetry.pressurePsi);
    const temp = temperature(telemetry.temperatureC);
    // NASA sends some of these as codes; the tiles show what they mean, as the Systems view does.
    words = tileWords(telemetry);
    tiles.push(
      { label: t("next.power"), value: `${telemetry.powerKw.toFixed(1)} kW`, sub: "" },
      {
        label: t("next.air"),
        value: `${p.value.toFixed(1)} ${p.unit}`,
        sub: `O₂ ${telemetry.oxygenPercent.toFixed(1)}% · CO₂ ${telemetry.co2Percent.toFixed(2)}%`,
      },
      { label: t("next.thermal"), value: `${temp.value.toFixed(1)} ${temp.unit}`, sub: t("next.cabinAverage") },
      {
        label: t("next.attitude"),
        value: telemetry.attitudeMode || "—",
        sub: `${telemetry.attitude.cmgsOnline}/4 ${t("next.gyros")} · ${words.momentumPercent.toFixed(0)}% ${t("next.momentum")}`,
      }
    );
  }
  if (relays !== null) {
    // With no relay satellite in view the station cannot reach the ground: say so.
    const relayLine = relays === 0 ? t("next.relayNone") : t("next.relayInView");
    tiles.push({
      label: t("next.comms"),
      value: `${relays}/3`,
      sub: telemetry
        ? `${relayLine} · ${telemetry.comms.kuTransmitOn ? t("next.kuUp") : t("next.kuDown")}`
        : relayLine,
      alert: relays === 0,
    });
  }
  if (telemetry && words) {
    tiles.push(
      {
        label: t("next.canadarm"),
        value: words.armBase,
        sub: t("sys.armFreeEndIs").replace("{state}", words.armFreeEnd),
      },
      {
        label: t("next.airlock"),
        value: `${telemetry.airlock.crewLockPressureMmhg.toFixed(0)} mmHg`,
        sub: `${t("next.crewLock")} · ${t("next.pump")} ${words.pump.toLocaleLowerCase(locale)}`,
      },
      {
        label: t("next.spacesuits"),
        value: telemetry.emuBatteries.active ? t("next.chargersOn") : t("next.chargersOff"),
        sub: t("next.suitBatteries"),
      }
    );
  }

  if (tiles.length === 0) return null;
  return (
    <div className="nx-tiles">
      {tiles.map((tile) => (
        <div key={tile.label} className="nx-tile">
          <span className="nx-label">{tile.label}</span>
          <span className={tile.alert ? "nx-tile-value nx-tone-bad nx-toned-text" : "nx-tile-value"}>
            {tile.value}
          </span>
          {tile.sub && <span className={tile.alert ? "nx-sub nx-tone-bad nx-toned-text" : "nx-sub"}>{tile.sub}</span>}
        </div>
      ))}
    </div>
  );
}
