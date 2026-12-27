"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import Flag from "@/components/shared/Flag";
import { useTelemetryStream } from "@/hooks/useTelemetryStream";
import { useBuildCheck } from "@/hooks/useBuildCheck";
import { useDashboardNow } from "@/hooks/useDashboardNow";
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
import {
  DISPLAY_SCENES,
  compassPoint,
  nextScene,
  parseDisplayConfig,
  type DisplayScene,
} from "@/lib/display-config";
import { useNextPasses, useSampleTelemetry, useStationEvents } from "./hooks";
import { SystemTiles } from "./NextDashboard";

// Leaflet needs the browser, so the map never renders on the server.
const GroundTrackPanel = dynamic(() => import("@/components/panels/GroundTrackPanel"), {
  ssr: false,
});

const SCENE_LABEL: Record<DisplayScene, string> = {
  orbit: "display.sceneOrbit",
  station: "display.sceneStation",
  crew: "display.sceneCrew",
  sky: "display.sceneSky",
  systems: "display.sceneSystems",
};

/** Predictions reach two days ahead, so ask again well within that. */
const PASS_REFRESH_MS = 3 * 60 * 60 * 1000;
/** Hide the pointer and the controls this long after the last movement. */
const IDLE_AFTER_MS = 4000;
/** Left alone this long, a map someone moved goes back to showing the whole world. */
const MAP_HOME_AFTER_MS = 30_000;
/** A list longer than this switches to one line per entry so it still fits. */
const ROOMY_CREW_ROWS = 7;
const ROOMY_VEHICLE_ROWS = 6;

const subscribeNever = () => () => {};

function subscribeFullscreen(onChange: () => void): () => void {
  document.addEventListener("fullscreenchange", onChange);
  return () => document.removeEventListener("fullscreenchange", onChange);
}

/** Keep the screen awake while the display is showing, where the browser allows it. */
function useScreenAwake() {
  useEffect(() => {
    if (!("wakeLock" in navigator)) return;
    let sentinel: WakeLockSentinel | null = null;
    let cancelled = false;
    // The browser drops the lock whenever the page is hidden, so take it again on return.
    const acquire = () => {
      if (document.visibilityState !== "visible") return;
      navigator.wakeLock
        .request("screen")
        .then((lock) => {
          if (cancelled) void lock.release().catch(() => {});
          else sentinel = lock;
        })
        .catch(() => {
          // Refused (battery saver, policy): the display still works.
        });
    };
    acquire();
    document.addEventListener("visibilitychange", acquire);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", acquire);
      void sentinel?.release().catch(() => {});
    };
  }, []);
}

/** True once the pointer and keyboard have been still for `afterMs`. */
function useIdle(afterMs: number): boolean {
  const [idle, setIdle] = useState(false);
  useEffect(() => {
    let timer = setTimeout(() => setIdle(true), afterMs);
    const wake = () => {
      setIdle(false);
      clearTimeout(timer);
      timer = setTimeout(() => setIdle(true), afterMs);
    };
    window.addEventListener("pointermove", wake);
    window.addEventListener("pointerdown", wake);
    window.addEventListener("keydown", wake);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("pointermove", wake);
      window.removeEventListener("pointerdown", wake);
      window.removeEventListener("keydown", wake);
    };
  }, [afterMs]);
  return idle;
}

/**
 * A full-screen, hands-off view for a TV or kiosk: the map stays up, a side
 * panel rotates through scenes, and the crew flags, the next event and the
 * online count stay pinned along the bottom. Settings come from the address
 * (see display-config.ts).
 */
export function WallDisplay() {
  // Pick up a new deploy without anyone touching the screen.
  useBuildCheck([]);
  useScreenAwake();
  const idle = useIdle(IDLE_AFTER_MS);
  // A map someone dragged or zoomed goes back to the whole world once they have left.
  const unattended = useIdle(MAP_HOME_AFTER_MS);

  const { t, locale, setPageLocale } = useLocale();
  const { mode, setMode, formatTime, clockFormat, setClockFormat, setPageClockFormat, clockLabel } = useTime();
  const { distance, speed, setPageUnits } = useUnits();
  const { activeEvent: contextEvent } = useEvent();
  const now = useDashboardNow();

  const search = useSyncExternalStore(subscribeNever, () => window.location.search, () => "");
  const host = useSyncExternalStore(subscribeNever, () => window.location.host, () => "");
  const canFullscreen = useSyncExternalStore(subscribeNever, () => document.fullscreenEnabled === true, () => false);
  const isFullscreen = useSyncExternalStore(subscribeFullscreen, () => document.fullscreenElement !== null, () => false);
  const config = useMemo(() => parseDisplayConfig(search), [search]);

  // Settings from the address. The display is always live, even if the
  // dashboard it was opened from was replaying.
  useEffect(() => {
    if (!config.locale) return;
    // For this screen only: a language in the address is not the reader's
    // saved choice, and must not replace it.
    setPageLocale(config.locale);
    return () => setPageLocale(null);
  }, [config.locale, setPageLocale]);
  useEffect(() => {
    if (!config.units) return;
    // For this screen only, as with the language.
    setPageUnits(config.units);
    return () => setPageUnits(null);
  }, [config.units, setPageUnits]);
  useEffect(() => {
    if (!config.clock) return;
    // For this screen only, as with the language. Pressing the clock on the
    // screen is the reader's own choice and takes over from the address.
    setPageClockFormat(config.clock);
    return () => setPageClockFormat(null);
  }, [config.clock, setPageClockFormat]);
  useEffect(() => {
    if (mode !== "LIVE") setMode("LIVE");
  }, [mode, setMode]);

  const stream = useTelemetryStream(true);
  const { orbital, solar, crew, docking } = stream;
  // Development aid only; always null in a production build.
  const sampleTelemetry = useSampleTelemetry();
  const telemetryPaused = !sampleTelemetry && (stream.telemetryStatus?.stale ?? false);
  const telemetry = telemetryPaused ? null : (sampleTelemetry ?? stream.telemetry);

  const events = useStationEvents();
  const passes = useNextPasses({ fixed: config.coords, refreshMs: PASS_REFRESH_MS });

  const crewMembers = crew?.crew ?? [];
  const activeEvent = stream.activeEvent ?? contextEvent;
  const eventNow = (activeEvent?.status === "active" ? activeEvent : null) ?? events.active;
  const eventNext = now === null ? undefined : events.upcoming.find((e) => e.scheduledStart > now);
  const nextPass = now === null ? undefined : passes.passes.find((p) => p.setTime > now);

  // ── Scenes ────────────────────────────────────────────────────────────────
  // The systems scene is only on offer while there are readings to show: a
  // wall should never rotate to an empty screen.
  const available = useMemo(
    () => DISPLAY_SCENES.filter((s) => s !== "systems" || telemetry !== null),
    [telemetry]
  );
  // null until someone picks: then the address decides (a scene named there is held).
  const [picked, setPicked] = useState<DisplayScene | null>(null);
  const [heldByHand, setHeldByHand] = useState<boolean | null>(null);
  const wanted = picked ?? config.scene ?? available[0];
  const scene = available.includes(wanted) ? wanted : available[0];
  const held = heldByHand ?? config.scene !== null;

  useEffect(() => {
    if (held) return;
    const id = setTimeout(() => setPicked(nextScene(available, scene)), config.dwellMs);
    return () => clearTimeout(id);
  }, [held, available, scene, config.dwellMs]);

  const selectScene = (s: DisplayScene) => {
    if (s === scene) {
      setHeldByHand(!held);
    } else {
      setPicked(s);
      setHeldByHand(true);
    }
  };

  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    else void document.documentElement.requestFullscreen().catch(() => {});
  };

  // A connection can stay open and stall, and a wall display is left up for weeks.
  const streamDelayed = stream.connected && isStreamDelayed(stream.lastUpdate, now);

  let feed: { dot: string; label: string };
  if (stream.connected) feed = { dot: "nx-dot-green", label: t("next.feedLive") };
  else if (stream.reconnecting) feed = { dot: "nx-dot-amber", label: t("next.feedReconnecting") };
  else feed = { dot: "nx-dot-red", label: t("next.feedOffline") };

  const whole = (n: number) => Math.round(n).toLocaleString(locale);
  const waiting = <p className="nxd-line">{t("next.waiting")}</p>;

  return (
    <div className={`nxd${idle ? " nxd-idle" : ""}`}>
      <div className="nxd-controls">
        {canFullscreen && (
          <button type="button" className="nx-btn" onClick={toggleFullscreen}>
            {isFullscreen ? t("display.exitFullscreen") : t("display.fullscreen")}
          </button>
        )}
        <Link href="/next" className="nx-btn">
          {t("display.dashboard")}
        </Link>
      </div>

      <div className="nxd-stage">
        <header className="nxd-header">
          <div className="nxd-brand">
            <svg viewBox="0 0 28 28" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <ellipse cx="14" cy="14" rx="12" ry="5" transform="rotate(-30 14 14)" />
              <circle cx="14" cy="14" r="3" fill="currentColor" />
            </svg>
            <h1 className="nxd-title">{t("display.title")}</h1>
          </div>

          <nav className="nxd-scenes" aria-label={t("display.scenes")}>
            {available.map((s) => (
              <button
                key={s}
                type="button"
                className="nxd-scene"
                aria-current={s === scene ? "true" : undefined}
                title={t("display.sceneHint")}
                onClick={() => selectScene(s)}
              >
                <span>{t(SCENE_LABEL[s])}</span>
                <span className={`nxd-progress${held ? " nxd-progress-held" : ""}`}>
                  {/* Keyed by scene so the bar starts again each time the scene changes. */}
                  {s === scene && <span key={scene} style={{ animationDuration: `${config.dwellMs}ms` }} />}
                </span>
              </button>
            ))}
          </nav>

          <div className="nxd-header-end">
            <div className="nxd-statuses">
              <span className="nxd-status" role="status">
                <span className={`nx-dot ${feed.dot}`} />
                {feed.label}
              </span>
              {streamDelayed && (
                <span className="nxd-status nxd-amber" role="status">
                  <span className="nx-dot nx-dot-amber" />
                  {t("next.feedDelayed")}
                </span>
              )}
              {telemetryPaused && (
                <span className="nxd-status nxd-amber">
                  <span className="nx-dot nx-dot-amber" />
                  {t("next.telemetryPaused")}
                </span>
              )}
              {held && (
                <span className="nxd-status nxd-amber" role="status">
                  {t("display.held")}
                </span>
              )}
            </div>
            <button
              type="button"
              className="nxd-clock"
              onClick={() => setClockFormat(clockFormat === "utc" ? "local" : "utc")}
              title={t("next.clockToggle")}
            >
              {now === null ? "--:--:--" : formatTime(new Date(now))} <small>{clockLabel}</small>
            </button>
          </div>
        </header>

        <div className="nxd-body">
          <div className="nxd-map">
            <GroundTrackPanel orbital={orbital} bare resting={unattended} />
            <p className="nxd-legend">
              <span>
                <span className="nxd-key-dot" />
                {t("display.legendStation")}
              </span>
              <span>
                <span className="nxd-key-line" />
                {t("display.legendBehind")}
              </span>
              <span>
                <span className="nxd-key-line nxd-key-dashed" />
                {t("display.legendAhead")}
              </span>
              <span>
                <span className="nxd-key-sun" />
                {t("display.legendSun")}
              </span>
            </p>
          </div>

          <section className="nxd-panel" aria-label={t(SCENE_LABEL[scene])}>
            {scene === "orbit" &&
              (orbital ? (
                <>
                  <div className="nxd-block">
                    <span className="nxd-kicker">{t("display.whereNow")}</span>
                    <span className="nxd-big nx-mono">{formatCoords(orbital.lat, orbital.lon, locale)}</span>
                  </div>
                  <div className="nxd-figures">
                    <div className="nxd-figure">
                      <span className="nxd-figure-label">{t("display.height")}</span>
                      <span className="nxd-figure-value">
                        {whole(distance(orbital.altitude).value)}
                        <small> {distance(orbital.altitude).unit}</small>
                      </span>
                    </div>
                    <div className="nxd-figure">
                      <span className="nxd-figure-label">{t("next.speed")}</span>
                      <span className="nxd-figure-value">
                        {whole(speed(orbital.speedKmH).value)}
                        <small> {speed(orbital.speedKmH).unit}</small>
                      </span>
                    </div>
                  </div>
                  <div className="nxd-block">
                    <span className={`nxd-light${orbital.isInSunlight ? " nxd-amber" : ""}`}>
                      {orbital.isInSunlight ? t("next.inDaylight") : t("next.inShadow")}
                    </span>
                    {orbital.isInSunlight && orbital.sunsetIn !== null && (
                      <span className="nxd-line">
                        {t("next.sunsetIn")} <b className="nx-num">{formatDuration(orbital.sunsetIn, locale)}</b>
                      </span>
                    )}
                    {!orbital.isInSunlight && orbital.sunriseIn !== null && (
                      <span className="nxd-line">
                        {t("next.sunriseIn")} <b className="nx-num">{formatDuration(orbital.sunriseIn, locale)}</b>
                      </span>
                    )}
                  </div>
                  <p className="nxd-line">
                    {t("display.lap")} <b className="nx-num">{formatPeriod(orbital.period, locale)}</b>
                    <br />
                    {t("next.orbitNumber")} <b className="nx-num">#{formatOrbitNumber(orbital.revolutionNumber)}</b>
                  </p>
                </>
              ) : (
                waiting
              ))}

            {scene === "station" &&
              (docking ? (
                <>
                  <div className="nxd-block">
                    <span className="nxd-kicker">{t("next.docked")}</span>
                    <span className="nxd-big">
                      {docking.length} {t("next.vehiclesDocked")}
                    </span>
                  </div>
                  <ul className={`nxd-list${docking.length > ROOMY_VEHICLE_ROWS ? " nxd-list-dense" : ""}`}>
                    {docking.map((d) => (
                      <li key={`${d.name}-${d.port}`} className="nxd-row">
                        <span className="nxd-flag">
                          <Flag code={d.flagCode} size={24} />
                        </span>
                        <span className="nxd-row-main">
                          <span className="nxd-row-name">{d.name}</span>
                          <span className="nxd-row-sub">
                            {d.port} · {d.type} · {d.operator}
                          </span>
                        </span>
                        {now !== null && (
                          <span className="nxd-row-end">
                            {daysBetween(d.dockedAt, now)} {t("next.days")}
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                  <p className="nxd-line">
                    {orbital && (
                      <>
                        <b className="nx-num">
                          {regionVisibility(orbital.lon, orbital.altitude).filter((r) => r.inView).length}/3
                        </b>{" "}
                        {t("next.relayInView")}
                      </>
                    )}
                    {/* The docking feed is kept by hand, so say how fresh it is. */}
                    {docking[0]?.feedUpdatedAt ? (
                      <>
                        {orbital && <br />}
                        <span className="nxd-fine">
                          {t("display.dockingAsOf")}{" "}
                          {new Date(docking[0].feedUpdatedAt).toLocaleDateString(locale, {
                            year: "numeric",
                            month: "short",
                            day: "numeric",
                          })}
                        </span>
                      </>
                    ) : null}
                  </p>
                </>
              ) : (
                waiting
              ))}

            {scene === "crew" &&
              (crew ? (
                <>
                  <div className="nxd-block">
                    <span className="nxd-kicker">
                      {t("next.expedition")} {crew.expedition}
                    </span>
                    <span className="nxd-big">
                      {crewMembers.length} {t("display.people")}
                    </span>
                  </div>
                  <ul className={`nxd-list${crewMembers.length > ROOMY_CREW_ROWS ? " nxd-list-dense" : ""}`}>
                    {crewMembers.map((m, i) => (
                      <li key={`${m.name}-${i}`} className="nxd-row">
                        <span className="nxd-flag">
                          <Flag code={m.nationality} size={24} />
                        </span>
                        <span className="nxd-row-main">
                          <span className="nxd-row-name">{m.name}</span>
                          <span className="nxd-row-sub">{m.role}</span>
                        </span>
                        <span className="nxd-row-end">{m.agency}</span>
                      </li>
                    ))}
                  </ul>
                </>
              ) : (
                waiting
              ))}

            {scene === "sky" && (
              <>
                {solar ? (
                  <div className="nxd-block">
                    <span className="nxd-kicker">{t("next.spaceWeather")}</span>
                    <span className="nxd-big">
                      Kp {solar.kpIndex} · {kpLabelText(solar.kpLabel, t)}
                    </span>
                    <span className="nxd-line">
                      {t("next.xray")} <b className="nx-num">{solar.xrayClass}</b> · {t("next.radiationRisk")}
                      {t("next.colon")} <b>{radiationRiskText(solar.radiationRisk, t, locale)}</b>
                    </span>
                    <span className="nxd-fine">
                      {t("display.weatherAsOf")} {formatTime(new Date(solar.timestamp))} {clockLabel}
                    </span>
                  </div>
                ) : (
                  waiting
                )}
                <div className="nxd-callout">
                  <span className="nxd-line">{t("display.seeIt")}</span>
                  {passes.status === "ready" &&
                    (nextPass && now !== null ? (
                      <>
                        <span className="nxd-callout-big">
                          {new Date(nextPass.riseTime).toLocaleString(locale, {
                            weekday: "long",
                            hour: "2-digit",
                            minute: "2-digit",
                            // The clock above may be on UTC; this is the screen's own time.
                            timeZoneName: "short",
                          })}
                        </span>
                        <span className="nxd-line">
                          {nextPass.riseTime > now && (
                            <>
                              {t("next.passIn")}{" "}
                              <b className="nx-num">{formatDuration((nextPass.riseTime - now) / 1000, locale)}</b> ·{" "}
                            </>
                          )}
                          {t(`passes.${nextPass.quality}`)}, {t(`display.rise${compassPoint(nextPass.riseAzimuth)}`)},{" "}
                          {Math.round(nextPass.maxElevation)}° {t("next.passMax")}
                        </span>
                      </>
                    ) : (
                      <span className="nxd-line">{t("next.noPass")}</span>
                    ))}
                  {passes.status === "idle" &&
                    (config.coords ? (
                      <span className="nxd-line">{t("next.waiting")}</span>
                    ) : (
                      <>
                        <span className="nxd-line">{t("display.allowLocation")}</span>
                        <button type="button" className="nxd-action" onClick={passes.locate}>
                          {t("next.useLocation")}
                        </button>
                      </>
                    ))}
                  {passes.status === "locating" && <span className="nxd-line">{t("next.locating")}</span>}
                  {passes.status === "denied" && <span className="nxd-line">{t("next.locationDenied")}</span>}
                  {passes.status === "error" && <span className="nxd-line">{t("next.passError")}</span>}
                </div>
              </>
            )}

            {scene === "systems" && (
              <>
                <span className="nxd-kicker">{t("next.systems")}</span>
                <SystemTiles telemetry={telemetry} orbital={orbital} />
              </>
            )}
          </section>
        </div>

        <footer className="nxd-footer">
          <div>
            <span className="nxd-flags">
              {crewMembers.map((m, i) => (
                <span key={`${m.name}-${i}`} className="nxd-flag">
                  <Flag code={m.nationality} size={24} />
                </span>
              ))}
            </span>
            {crew && (
              <span className="nxd-nowrap">
                <b>{crewMembers.length}</b> <span className="nxd-muted">{t("display.people")}</span>
              </span>
            )}
          </div>
          <div className="nxd-event">
            {eventNow ? (
              <>
                <span className="nxd-accent nxd-nowrap">{t("next.happeningNow")}:</span>
                <b className="nxd-event-title">{eventNow.title}</b>
              </>
            ) : eventNext && now !== null ? (
              <>
                <span className="nxd-muted nxd-nowrap">{t("display.next")}</span>
                <b className="nxd-event-title">{eventNext.title}</b>
                <span className="nxd-muted nxd-nowrap">
                  {t("next.passIn")} {formatDuration((eventNext.scheduledStart - now) / 1000, locale)}
                </span>
              </>
            ) : null}
          </div>
          {stream.visitorCount > 0 && (
            <div className="nxd-nowrap">
              <b className="nx-num">{stream.visitorCount.toLocaleString(locale)}</b>
              <span className="nxd-muted">{t("next.watching")}</span>
            </div>
          )}
          <div className="nxd-url">{host}</div>
        </footer>
      </div>
    </div>
  );
}
