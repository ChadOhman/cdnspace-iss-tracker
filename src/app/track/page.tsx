"use client";

import { useEffect, useRef, useState, useCallback, useSyncExternalStore } from "react";
import Link from "next/link";
import { useTelemetryStream } from "@/hooks/useTelemetryStream";
import { useBuildCheck } from "@/hooks/useBuildCheck";
import { useLocale } from "@/context/LocaleContext";
import { useUnits } from "@/context/UnitsContext";
import type { PassPrediction } from "@/lib/types";
import { DEFAULT_MIN_ELEV, passesUrl, readStoredMinElev, type MinElev } from "@/lib/pass-settings";
import { formatAzimuth, visibilityLine, visibilityWords } from "@/lib/pass-format";
import PassDetailModal from "@/components/modals/PassDetailModal";
import {
  DEFAULT_ALT_UNIT,
  altitudeText,
  altitudeToMetres,
  readStoredAltUnit,
  readStoredObserver,
  storeAltUnit,
  storeObserver,
  subscribeObserver,
  type AltUnit,
  type ObserverLoc,
} from "@/lib/observer-location";
import {
  COVER_FROM,
  COVER_TO,
  WORLD_OFFSETS,
  WorldFollower,
  copiesOfPoint,
  copyNearest,
  minZoomForWidth,
} from "@/lib/map-wrap";
import { TDRS_REGIONS } from "@/lib/tdrs";
import { formatOrbitNumber } from "@/lib/orbit-number";
import {
  connectTelescope,
  disconnectTelescope,
  getTelescopeState,
  slewToCoordinates,
  setTracking,
  abortSlew,
  type AlpacaState,
} from "@/lib/alpaca";
import { computeTopocentric, formatRA, formatDec, type TopocentricResult } from "@/lib/topocentric";

// ── Constants ────────────────────────────────────────────────────────────────

const MAX_PATH_POINTS = 5400;
const ISS_INCLINATION_DEG = 51.64;
const ORBITAL_PERIOD_SEC = 92 * 60 + 34; // ~5554 seconds
const EARTH_ROTATION_DEG_PER_SEC = 360 / 86400;
const FUTURE_STEP_SEC = 30;
const FUTURE_STEPS = (90 * 60) / FUTURE_STEP_SEC;

const EARTH_RADIUS_KM = 6371;

// ── Helper functions ─────────────────────────────────────────────────────────

function formatSeconds(sec: number | null): string {
  if (sec === null) return "—";
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) return `${h}h ${m}m ${s}s`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

function formatLatLon(lat: number, lon: number): { latStr: string; lonStr: string } {
  const latStr = `${Math.abs(lat).toFixed(4)}° ${lat >= 0 ? "N" : "S"}`;
  const lonStr = `${Math.abs(lon).toFixed(4)}° ${lon >= 0 ? "E" : "W"}`;
  return { latStr, lonStr };
}

function formatPassTime(ts: number): string {
  return new Date(ts).toLocaleString(undefined, {
    month: "short", day: "numeric",
    hour: "2-digit", minute: "2-digit",
  });
}

function formatDuration(riseTs: number, setTs: number): string {
  const sec = Math.round((setTs - riseTs) / 1000);
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}m ${s}s`;
}

/** Haversine distance in km */
function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(a));
}

/**
 * Simplified elevation angle of ISS from observer.
 * Uses: atan2(alt_iss - R*(1-cos(sigma)), R*sin(sigma))
 * where sigma is the central angle between observer and sub-satellite point.
 */
function issElevationDeg(
  obsLat: number, obsLon: number,
  issLat: number, issLon: number,
  issAltKm: number
): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const toDeg = (r: number) => (r * 180) / Math.PI;
  const sigma = toRad(haversineKm(obsLat, obsLon, issLat, issLon) / EARTH_RADIUS_KM * 180 / Math.PI);
  // rho = Earth central angle in radians
  const rho = 2 * Math.asin(Math.sqrt(
    Math.sin(toRad(issLat - obsLat) / 2) ** 2 +
    Math.cos(toRad(obsLat)) * Math.cos(toRad(issLat)) * Math.sin(toRad(issLon - obsLon) / 2) ** 2
  ));
  const R = EARTH_RADIUS_KM;
  const H = issAltKm;
  // Horizontal range from observer to ISS ground track
  const d_h = R * rho;
  const d_v = H;
  const elev = Math.atan2(d_v - R * (1 - Math.cos(rho)), d_h);
  return toDeg(elev);
}

// ── Sub-solar point & terminator helpers ─────────────────────────────────────

function getSubSolarPoint(date: Date): { lat: number; lon: number } {
  const jd = date.getTime() / 86400000 + 2440587.5;
  const T = (jd - 2451545.0) / 36525;
  const L = (280.46646 + 36000.76983 * T) % 360;
  const M = (357.52911 + 35999.05029 * T) % 360;
  const Mrad = M * Math.PI / 180;
  const C = 1.9146 * Math.sin(Mrad) + 0.02 * Math.sin(2 * Mrad);
  const sunLon = (L + C) * Math.PI / 180;
  const obliq = (23.439 - 0.013 * T) * Math.PI / 180;
  const lat = Math.asin(Math.sin(obliq) * Math.sin(sunLon)) * 180 / Math.PI;
  const JD0 = Math.floor(jd - 0.5) + 0.5;
  const UT = (jd - JD0) * 24;
  const GMST = (6.697375 + 0.0657098242 * (JD0 - 2451545) + 1.00273791 * UT) % 24;
  const sunRA = Math.atan2(Math.cos(obliq) * Math.sin(sunLon), Math.cos(sunLon)) * 180 / Math.PI;
  const lon = sunRA - GMST * 15;
  return { lat, lon: ((lon + 540) % 360) - 180 };
}

// Twilight bands (sun elevation below horizon).
// -6° civil, -12° nautical, -18° astronomical. Plus 0° (ground sunset).
const TWILIGHT_BANDS = [
  { elevDeg: 0, opacity: 0.08 },
  { elevDeg: -6, opacity: 0.1 },
  { elevDeg: -12, opacity: 0.12 },
  { elevDeg: -18, opacity: 0.12 },
];

/**
 * Find latitude at a given longitude where solar elevation equals elevRad.
 * Uses the general solar elevation formula and solves for lat.
 */
function terminatorLatAtLonAtElevation(
  lonDeg: number,
  subSolar: { lat: number; lon: number },
  elevRad: number
): number {
  const dec = (subSolar.lat * Math.PI) / 180;
  const H = ((lonDeg - subSolar.lon) * Math.PI) / 180;
  const a = Math.sin(dec);
  const b = Math.cos(dec) * Math.cos(H);
  const c = Math.sin(elevRad);
  const R = Math.sqrt(a * a + b * b);

  if (R < 1e-9) return 0;

  const ratio = c / R;
  if (ratio > 1) return -90;
  if (ratio < -1) return 90;

  const phi = Math.atan2(b, a);
  const lat1 = Math.asin(ratio) - phi;
  const lat2 = Math.PI - Math.asin(ratio) - phi;
  const norm = (x: number) => {
    while (x > Math.PI) x -= 2 * Math.PI;
    while (x < -Math.PI) x += 2 * Math.PI;
    return x;
  };
  const l1 = norm(lat1);
  const l2 = norm(lat2);
  return (Math.abs(l1) < Math.abs(l2) ? l1 : l2) * (180 / Math.PI);
}

/** Build a night polygon for a given solar elevation threshold. */
function buildNightPolygonAtElevation(
  subSolar: { lat: number; lon: number },
  elevDeg: number
): [number, number][] {
  const points: [number, number][] = [];
  const STEP = 2;
  const elevRad = (elevDeg * Math.PI) / 180;
  const terminatorPoints: [number, number][] = [];
  // The shading runs across every copy of the world drawn, so it does not
  // stop at the date line. The curve repeats every 360 degrees.
  for (let lon = COVER_FROM; lon <= COVER_TO; lon += STEP) {
    terminatorPoints.push([
      terminatorLatAtLonAtElevation(lon, subSolar, elevRad),
      lon,
    ]);
  }
  const southPoleInShadow = subSolar.lat > 0;
  if (southPoleInShadow) {
    points.push(...terminatorPoints);
    points.push([-90, COVER_TO]);
    points.push([-90, COVER_FROM]);
  } else {
    points.push(...terminatorPoints);
    points.push([90, COVER_TO]);
    points.push([90, COVER_FROM]);
  }
  return points;
}

function computeFutureTrack(
  lat: number, lon: number, steps: number, stepSec: number,
  pathHistory?: [number, number][]
): [number, number][] {
  const incRad = (ISS_INCLINATION_DEG * Math.PI) / 180;
  const omega = (2 * Math.PI) / ORBITAL_PERIOD_SEC;

  // Solve for initial orbital phase from current latitude
  const sinLat = Math.sin((lat * Math.PI) / 180);
  const clampedSin = Math.max(-1, Math.min(1, sinLat / Math.sin(incRad)));
  let phase = Math.asin(clampedSin);

  // If heading south, use the other half of the sine wave
  if (pathHistory && pathHistory.length >= 2) {
    const prev = pathHistory[pathHistory.length - 2];
    if (prev[0] > lat) phase = Math.PI - phase;
  }

  // Compute ascending node longitude from current position
  const lonOffset = Math.atan2(
    Math.cos(incRad) * Math.sin(phase),
    Math.cos(phase)
  ) * (180 / Math.PI);
  const ascendingNodeLon = lon - lonOffset;

  const points: [number, number][] = [];
  for (let i = 1; i <= steps; i++) {
    const dt = i * stepSec;
    const futurePhase = phase + omega * dt;

    const futureLat =
      Math.asin(Math.sin(incRad) * Math.sin(futurePhase)) * (180 / Math.PI);

    const futureNodeLon = ascendingNodeLon - EARTH_ROTATION_DEG_PER_SEC * dt;
    const futureLonOffset = Math.atan2(
      Math.cos(incRad) * Math.sin(futurePhase),
      Math.cos(futurePhase)
    ) * (180 / Math.PI);
    let futureLon = futureNodeLon + futureLonOffset;

    futureLon = ((futureLon + 540) % 360) - 180;
    points.push([futureLat, futureLon]);
  }
  return points;
}

// ── Sub-components ────────────────────────────────────────────────────────────

function CardHeader({ title, badge }: { title: string; badge?: React.ReactNode }) {
  return (
    <div style={{
      display: "flex", alignItems: "center", justifyContent: "space-between",
      padding: "6px 10px",
      background: "var(--color-bg-panel-header)",
      borderBottom: "1px solid var(--color-border-accent)",
      borderRadius: "6px 6px 0 0",
    }}>
      <span className="trk-card-title" style={{
        color: "var(--color-accent-cyan)",
        fontSize: 9,
        letterSpacing: "0.12em",
        fontFamily: "var(--font-jetbrains-mono)",
      }}>
        {title}
      </span>
      {badge}
    </div>
  );
}

function CardBody({ children, style }: { children: React.ReactNode; style?: React.CSSProperties }) {
  return (
    <div style={{ padding: "8px 10px", ...style }}>
      {children}
    </div>
  );
}

function Card({ children, style }: { children: React.ReactNode; style?: React.CSSProperties }) {
  return (
    <div style={{
      background: "var(--color-bg-panel)",
      border: "1px solid var(--color-border-accent)",
      borderRadius: 6,
      flexShrink: 0,
      ...style,
    }}>
      {children}
    </div>
  );
}

function Row({ label, value, valueColor }: {
  label: string;
  value: string | React.ReactNode;
  valueColor?: string;
}) {
  return (
    <div className="trk-row" style={{
      display: "flex",
      justifyContent: "space-between",
      alignItems: "baseline",
      marginBottom: 4,
    }}>
      <span className="trk-sm" style={{ color: "var(--color-text-muted)", fontSize: 9, letterSpacing: "0.04em" }}>
        {label}
      </span>
      <span className="trk-md" style={{
        color: valueColor ?? "var(--color-text-primary)",
        fontSize: 10,
        fontVariantNumeric: "tabular-nums",
        fontFamily: "var(--font-jetbrains-mono)",
      }}>
        {value}
      </span>
    </div>
  );
}

function Divider() {
  return <div style={{ borderTop: "1px solid var(--color-border-subtle)", margin: "6px 0" }} />;
}

// What the server draws: it cannot see the place saved in the browser.
const noObserver = (): ObserverLoc | null => null;
const defaultAltUnit = (): AltUnit => DEFAULT_ALT_UNIT;

// ── Main component ────────────────────────────────────────────────────────────

export default function TrackPage() {
  useBuildCheck([]);
  const { t } = useLocale();
  const { distance: distConv, speed: speedConv } = useUnits();
  const { orbital, telemetry, connected } = useTelemetryStream();

  // ── Observer location ──────────────────────────────────────────────────────
  // The saved place and unit live in browser storage. The server and the
  // first draw in the browser both see none, so the two match; the saved
  // values are applied straight after.
  const observer = useSyncExternalStore(subscribeObserver, readStoredObserver, noObserver);
  const altUnit = useSyncExternalStore(subscribeObserver, readStoredAltUnit, defaultAltUnit);

  // What is typed in each box. Null means untouched: the box shows the saved place.
  const [latDraft, setObsInputLat] = useState<string | null>(null);
  const [lonDraft, setObsInputLon] = useState<string | null>(null);
  const [altDraft, setObsInputAlt] = useState<string | null>(null);
  const obsInputLat = latDraft ?? (observer ? observer.lat.toString() : "");
  const obsInputLon = lonDraft ?? (observer ? observer.lon.toString() : "");
  const obsInputAlt = altDraft ?? (observer?.altitudeM ? altitudeText(observer.altitudeM, altUnit) : "");
  const [geoError, setGeoError] = useState<string | null>(null);

  const persistObserver = useCallback((loc: ObserverLoc) => {
    storeObserver(loc);
    // The boxes show the place just saved.
    setObsInputLat(null);
    setObsInputLon(null);
  }, []);

  const handleAltUnitChange = useCallback((unit: AltUnit) => {
    storeAltUnit(unit);
    // Re-display the current altitude in the new unit
    if (observer?.altitudeM !== undefined) {
      setObsInputAlt(altitudeText(observer.altitudeM, unit));
    }
  }, [observer]);

  const handleUseMyLocation = useCallback(() => {
    setGeoError(null);
    if (!navigator.geolocation) {
      setGeoError("Geolocation not supported by this browser.");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const altitudeM = typeof pos.coords.altitude === "number" && pos.coords.altitude !== null
          ? pos.coords.altitude
          : undefined;
        // With no height from the device, the altitude box keeps what it shows.
        setObsInputAlt(altitudeM !== undefined ? altitudeText(altitudeM, altUnit) : obsInputAlt);
        persistObserver({
          lat: pos.coords.latitude,
          lon: pos.coords.longitude,
          altitudeM,
        });
      },
      (err) => setGeoError(err.message),
      { timeout: 10000, enableHighAccuracy: true }
    );
  }, [persistObserver, altUnit, obsInputAlt]);

  const handleManualSet = useCallback(() => {
    const lat = parseFloat(obsInputLat);
    const lon = parseFloat(obsInputLon);
    if (isNaN(lat) || isNaN(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
      setGeoError("Invalid coordinates.");
      return;
    }
    let altitudeM: number | undefined;
    if (obsInputAlt.trim() !== "") {
      const parsedAlt = parseFloat(obsInputAlt);
      if (isNaN(parsedAlt)) {
        setGeoError("Invalid altitude.");
        return;
      }
      // Convert to meters if user entered feet
      altitudeM = altitudeToMetres(parsedAlt, altUnit);
    }
    setGeoError(null);
    persistObserver({ lat, lon, altitudeM });
  }, [obsInputLat, obsInputLon, obsInputAlt, altUnit, persistObserver]);

  // For the three boxes of the place. They keep the full keyboard, because
  // the number pad on an iPhone has no minus sign for west and south. Its
  // Enter key saves, as SET does.
  const placeInputProps: React.InputHTMLAttributes<HTMLInputElement> = {
    autoCapitalize: "off",
    autoCorrect: "off",
    spellCheck: false,
    enterKeyHint: "done",
    onKeyDown: (e) => {
      if (e.key === "Enter") handleManualSet();
    },
  };

  // ── Pass predictions ───────────────────────────────────────────────────────
  const [passes, setPasses] = useState<PassPrediction[] | null>(null);
  const [passesLoading, setPassesLoading] = useState(false);
  const [passesError, setPassesError] = useState<string | null>(null);
  // The setting the list on screen was made with, and the pass opened from it.
  const [passesMinElev, setPassesMinElev] = useState<MinElev>(DEFAULT_MIN_ELEV);
  const [openPass, setOpenPass] = useState<PassPrediction | null>(null);
  const lastObsKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!observer) return;
    // Honour the user's global pass-predictor minimum elevation preference
    // (set on the dashboard's Pass Predictions panel). passesUrl rounds the
    // place, so the exact position stays in this browser, where the pointing
    // maths uses it. A move too small to change the address asks for nothing.
    const minElev = readStoredMinElev();
    const url = passesUrl(observer.lat, observer.lon, minElev);
    if (url === lastObsKeyRef.current) return;
    lastObsKeyRef.current = url;

    setPassesLoading(true);
    setPassesError(null);
    fetch(url)
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json() as Promise<PassPrediction[]>;
      })
      .then((data) => {
        setPasses(data.slice(0, 5));
        setPassesMinElev(minElev);
        setPassesLoading(false);
      })
      .catch((e: Error) => { setPassesError(e.message); setPassesLoading(false); });
  }, [observer]);

  // ── Observer-derived values ────────────────────────────────────────────────
  const obsValues = (() => {
    if (!observer || !orbital) return null;
    const distKm = haversineKm(observer.lat, observer.lon, orbital.lat, orbital.lon);
    const elevDeg = issElevationDeg(observer.lat, observer.lon, orbital.lat, orbital.lon, orbital.altitude);
    const aboveHorizon = elevDeg > 0;
    const visible = aboveHorizon && orbital.isInSunlight;
    return { distKm, elevDeg, aboveHorizon, visible };
  })();

  // ── Topocentric RA/Dec for telescope pointing ─────────────────────────────
  const topo: TopocentricResult | null = (() => {
    if (!observer || !orbital) return null;
    return computeTopocentric(
      { lat: orbital.lat, lon: orbital.lon, altitudeKm: orbital.altitude },
      { lat: observer.lat, lon: observer.lon, altitudeM: observer.altitudeM },
      Date.now()
    );
  })();

  // ── Telescope (ASCOM Alpaca) ───────────────────────────────────────────────
  const [telescopeHost, setTelescopeHost] = useState("192.168.1.100:11111");
  const [alpacaState, setAlpacaState] = useState<AlpacaState | null>(null);
  const [telescopeStatus, setTelescopeStatus] = useState<
    "disconnected" | "connecting" | "connected" | "slewing"
  >("disconnected");
  const [telescopeError, setTelescopeError] = useState<string | null>(null);
  const [isTracking, setIsTracking] = useState(false);
  // Auto-follow: when enabled, continuously re-slew the telescope to the
  // ISS's current topocentric RA/Dec while it's above the horizon.
  const [autoFollow, setAutoFollow] = useState(false);
  const [autoFollowStatus, setAutoFollowStatus] = useState<
    "idle" | "waiting" | "following"
  >("idle");

  useEffect(() => {
    const stored = localStorage.getItem("alpaca_host");
    if (stored) setTelescopeHost(stored);
  }, []);

  const handleTelescopeConnect = useCallback(async () => {
    setTelescopeStatus("connecting");
    setTelescopeError(null);
    try {
      localStorage.setItem("alpaca_host", telescopeHost);
    } catch { /* ignore */ }
    try {
      await connectTelescope(telescopeHost);
      const state = await getTelescopeState(telescopeHost);
      setAlpacaState(state);
      setTelescopeStatus("connected");
      setIsTracking(state.tracking);
    } catch (err) {
      setTelescopeError(err instanceof Error ? err.message : String(err));
      setTelescopeStatus("disconnected");
    }
  }, [telescopeHost]);

  const handleTelescopeDisconnect = useCallback(async () => {
    try {
      await disconnectTelescope(telescopeHost);
    } catch { /* ignore */ }
    setAlpacaState(null);
    setTelescopeStatus("disconnected");
    setIsTracking(false);
  }, [telescopeHost]);

  const handleGoto = useCallback(async () => {
    if (telescopeStatus !== "connected" || !topo) return;
    setTelescopeStatus("slewing");
    setTelescopeError(null);
    try {
      await slewToCoordinates(telescopeHost, topo.ra, topo.dec);
      setTelescopeStatus("connected");
    } catch (err) {
      setTelescopeError(err instanceof Error ? err.message : String(err));
      setTelescopeStatus("connected");
    }
  }, [telescopeStatus, topo, telescopeHost]);

  const handleTrackToggle = useCallback(async () => {
    if (telescopeStatus !== "connected") return;
    const next = !isTracking;
    try {
      await setTracking(telescopeHost, next);
      setIsTracking(next);
    } catch (err) {
      setTelescopeError(err instanceof Error ? err.message : String(err));
    }
  }, [telescopeStatus, isTracking, telescopeHost]);

  const handleAbort = useCallback(async () => {
    try {
      await abortSlew(telescopeHost);
      setTelescopeStatus("connected");
    } catch (err) {
      setTelescopeError(err instanceof Error ? err.message : String(err));
    }
  }, [telescopeHost]);

  // ── Auto-follow loop ─────────────────────────────────────────────────────
  // Keep refs to the latest values so the interval callback doesn't close
  // over stale state.
  const orbitalRef = useRef(orbital);
  const observerRef = useRef(observer);
  const telescopeHostRef = useRef(telescopeHost);
  const telescopeStatusRef = useRef(telescopeStatus);
  useEffect(() => { orbitalRef.current = orbital; }, [orbital]);
  useEffect(() => { observerRef.current = observer; }, [observer]);
  useEffect(() => { telescopeHostRef.current = telescopeHost; }, [telescopeHost]);
  useEffect(() => { telescopeStatusRef.current = telescopeStatus; }, [telescopeStatus]);

  const handleAutoFollowToggle = useCallback(() => {
    setAutoFollow((prev) => !prev);
  }, []);

  useEffect(() => {
    if (!autoFollow) {
      setAutoFollowStatus("idle");
      return;
    }
    if (telescopeStatus === "disconnected") {
      // Can't follow if we're not connected. Keep the switch on so the
      // user sees it stays armed; just don't tick.
      setAutoFollowStatus("waiting");
      return;
    }

    // Re-slew every 2 seconds while the ISS is above 10° elevation.
    // Below that we stay idle so we don't spam the mount near the horizon.
    const MIN_ELEV_DEG = 10;
    const TICK_MS = 2000;
    let inFlight = false;

    const tick = async () => {
      if (inFlight) return;
      const orb = orbitalRef.current;
      const obs = observerRef.current;
      const host = telescopeHostRef.current;
      const status = telescopeStatusRef.current;
      if (!orb || !obs || status === "disconnected") {
        setAutoFollowStatus("waiting");
        return;
      }
      const t = computeTopocentric(
        { lat: orb.lat, lon: orb.lon, altitudeKm: orb.altitude },
        { lat: obs.lat, lon: obs.lon, altitudeM: obs.altitudeM },
        Date.now()
      );
      if (t.elevation < MIN_ELEV_DEG) {
        setAutoFollowStatus("waiting");
        return;
      }
      setAutoFollowStatus("following");
      inFlight = true;
      try {
        await slewToCoordinates(host, t.ra, t.dec);
      } catch (err) {
        setTelescopeError(err instanceof Error ? err.message : String(err));
      } finally {
        inFlight = false;
      }
    };

    // Fire once immediately, then on interval.
    tick();
    const id = setInterval(tick, TICK_MS);
    return () => clearInterval(id);
  }, [autoFollow, telescopeStatus]);

  // ── Leaflet refs ───────────────────────────────────────────────────────────
  const mapRef = useRef<HTMLDivElement>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const mapInstanceRef = useRef<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const markerRef = useRef<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const polylineRef = useRef<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const futurePolylineRef = useRef<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const tdrsLayerRef = useRef<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const popupRef = useRef<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const obsMarkerRef = useRef<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const obsLineRef = useRef<any>(null);
  // Stacked twilight polygons (one per band) for fuzzy terminator
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const twilightPolygonRefs = useRef<any[]>([]);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sunMarkerRef = useRef<any>(null);
  const terminatorIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  // Keeps everything drawn on the copies of the world around the view.
  const wrapRef = useRef<WorldFollower | null>(null);
  const pathHistoryRef = useRef<[number, number][]>([]);
  const initialCenteredRef = useRef(false);
  const mapResizeRef = useRef<ResizeObserver | null>(null);
  // Phone layout: the map can take the whole screen, and its legend opens on request.
  const [mapExpanded, setMapExpanded] = useState(false);
  const [legendOpen, setLegendOpen] = useState(false);

  // ── Initialize Leaflet ─────────────────────────────────────────────────────
  useEffect(() => {
    if (!mapRef.current) return;
    let cancelled = false;

    import("leaflet").then((L) => {
      if (cancelled || !mapRef.current || mapInstanceRef.current) return;
      // @ts-expect-error Leaflet attaches _leaflet_id
      if (mapRef.current._leaflet_id) return;

      // The imagery repeats sideways, so everything drawn on it is drawn on
      // the copies of the world around the view, and follows the view from
      // one copy to the next (see map-wrap). The zoom is limited so that
      // those copies are always enough.
      const minZoom = minZoomForWidth(mapRef.current.clientWidth);
      const map = L.map(mapRef.current, {
        center: [0, 0],
        zoom: Math.max(1, minZoom),
        minZoom,
        zoomControl: true,
        attributionControl: true,
        scrollWheelZoom: true,
      });
      map.on("resize", () => map.setMinZoom(minZoomForWidth(map.getSize().x)));
      const wrap = new WorldFollower(map);

      // Leaflet measures its box again only when the window changes size. On a
      // phone the box also changes when the map is expanded or the layout
      // turns, so the box itself is watched.
      if (typeof ResizeObserver !== "undefined") {
        const resize = new ResizeObserver(() => map.invalidateSize());
        resize.observe(mapRef.current);
        mapResizeRef.current = resize;
      }

      // On a phone the credits are cut to one line (track.css). A tap shows
      // them in full; the links in them still open.
      const credits = map.attributionControl?.getContainer();
      credits?.addEventListener("click", (e) => {
        if ((e.target as HTMLElement).closest("a")) return;
        credits.classList.toggle("is-open");
      });

      // Satellite imagery basemap
      L.tileLayer(
        "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
        { maxZoom: 18, attribution: "Tiles &copy; Esri &mdash; Source: Esri, i-cubed, USDA, USGS, AEX, GeoEye, Getmapping, Aerogrid, IGN, IGP, UPR-EGP, and the GIS User Community" }
      ).addTo(map);

      // Place names + borders overlay. Esri's reference layer is made to sit
      // on their imagery and needs no API key (CARTO's label tiles started
      // returning "API KEY REQUIRED" watermarks in Dec 2026).
      L.tileLayer(
        "https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}",
        { maxZoom: 18, opacity: 0.8 }
      ).addTo(map);

      // Stacked twilight overlays — fuzzy terminator using multiple elevation bands
      const subSolar = getSubSolarPoint(new Date());
      const twilightPolygons = TWILIGHT_BANDS.map((band) =>
        L.polygon([], {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          color: "none" as any,
          stroke: false,
          fillColor: "#000",
          fillOpacity: band.opacity,
          interactive: false,
        }).addTo(map)
      );
      twilightPolygonRefs.current = twilightPolygons;

      // Sun marker
      const sunIcon = L.divIcon({
        className: "",
        html: `<div style="font-size:18px;line-height:1;text-shadow:0 0 8px rgba(255,220,0,0.9);">☀️</div>`,
        iconSize: [22, 22],
        iconAnchor: [11, 11],
      });
      // One sun on each copy of the world.
      const sunMarkers = WORLD_OFFSETS.map((offset) =>
        L.marker([0, offset], { icon: sunIcon, interactive: false }).addTo(map)
      );

      const drawDayAndNight = (ss: { lat: number; lon: number }) => {
        TWILIGHT_BANDS.forEach((band, i) => {
          const polygon = twilightPolygons[i];
          wrap.place(polygon, buildNightPolygonAtElevation(ss, band.elevDeg), (pts) => polygon.setLatLngs(pts));
        });
        wrap.place(sunMarkers, copiesOfPoint(ss.lat, ss.lon), (at) =>
          sunMarkers.forEach((marker, i) => marker.setLatLng(at[i]))
        );
      };
      drawDayAndNight(subSolar);

      // Update terminator every 60 seconds
      const terminatorInterval = setInterval(() => {
        if (!mapInstanceRef.current) return;
        drawDayAndNight(getSubSolarPoint(new Date()));
      }, 60_000);
      terminatorIntervalRef.current = terminatorInterval;

      // ISS marker (18px with glow)
      const issIcon = L.divIcon({
        className: "",
        html: `<div style="
          width:18px;height:18px;border-radius:50%;
          background:#ff3d3d;
          box-shadow:0 0 14px 6px rgba(255,61,61,0.7);
          border:2px solid #fff;
          cursor:pointer;
        "></div>`,
        iconSize: [18, 18],
        iconAnchor: [9, 9],
        popupAnchor: [0, -14],
      });
      // One station marker on each copy of the world, and one popup between
      // them, opened on whichever copy is pressed. Its offset is what a popup
      // bound to the marker would get from the icon's anchor.
      const popup = L.popup({ closeButton: true, className: "iss-popup", offset: [0, -7] });
      const markers = WORLD_OFFSETS.map((offset) => {
        const marker = L.marker([0, offset], { icon: issIcon }).addTo(map);
        const open = () => {
          popup.setLatLng(marker.getLatLng()).openOn(map);
        };
        marker.on("click", open);
        marker.on("keypress", (e) => {
          if (e.originalEvent.key === "Enter") open();
        });
        return marker;
      });

      // Past ground track polyline (solid yellow)
      const polyline = L.polyline([], {
        color: "#ffd600", weight: 3, opacity: 0.9,
      }).addTo(map);

      // Future predicted track (dashed yellow)
      const futurePolyline = L.polyline([], {
        color: "#ffd600", weight: 2, opacity: 0.5, dashArray: "8 6",
      }).addTo(map);

      // TDRS region footprints
      const tdrsGroup = L.layerGroup().addTo(map);
      TDRS_REGIONS.forEach((region) => {
        const circles = WORLD_OFFSETS.map((offset) => {
          const circle = L.circle([0, region.lon + offset], {
            radius: 2_500_000,
            color: "#00e5ff", weight: 1, opacity: 0.2,
            fillColor: "#00e5ff", fillOpacity: 0.05,
          }).addTo(tdrsGroup);
          circle.bindTooltip(region.label, {
            permanent: true, direction: "center", className: "tdrs-label",
          });
          return circle;
        });
        wrap.place(circles, copiesOfPoint(0, region.lon), (at) =>
          circles.forEach((circle, i) => circle.setLatLng(at[i]))
        );
      });

      mapInstanceRef.current = map;
      wrapRef.current = wrap;
      markerRef.current = markers;
      polylineRef.current = polyline;
      futurePolylineRef.current = futurePolyline;
      tdrsLayerRef.current = tdrsGroup;
      popupRef.current = popup;
      sunMarkerRef.current = sunMarkers;
    });

    return () => { cancelled = true; };
  }, []);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (terminatorIntervalRef.current) {
        clearInterval(terminatorIntervalRef.current);
        terminatorIntervalRef.current = null;
      }
      mapResizeRef.current?.disconnect();
      mapResizeRef.current = null;
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
        wrapRef.current = null;
        markerRef.current = null;
        polylineRef.current = null;
        futurePolylineRef.current = null;
        tdrsLayerRef.current = null;
        popupRef.current = null;
        obsMarkerRef.current = null;
        obsLineRef.current = null;
        twilightPolygonRefs.current = [];
        sunMarkerRef.current = null;
      }
    };
  }, []);

  // ── Update ISS marker + track ──────────────────────────────────────────────
  useEffect(() => {
    if (!orbital || !markerRef.current || !mapInstanceRef.current || !wrapRef.current) return;
    const wrap = wrapRef.current;

    const latlng: [number, number] = [orbital.lat, orbital.lon];
    const markers = markerRef.current;
    wrap.place(markers, copiesOfPoint(orbital.lat, orbital.lon), (at) =>
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      markers.forEach((m: any, i: number) => m.setLatLng(at[i]))
    );

    if (popupRef.current) {
      const alt = distConv(orbital.altitude);
      const spd = speedConv(orbital.speedKmH);
      const { latStr, lonStr } = formatLatLon(orbital.lat, orbital.lon);
      popupRef.current.setContent(`
        <div style="font-family:monospace;font-size:11px;line-height:1.7;color:#e8f0fe;background:#0f1621;padding:4px 2px;">
          <div style="color:#00e5ff;font-size:10px;letter-spacing:.1em;margin-bottom:4px;">ISS POSITION</div>
          <div><span style="color:#94adc4">ALT</span> ${alt.value.toFixed(1)} ${alt.unit}</div>
          <div><span style="color:#94adc4">SPD</span> ${Math.round(spd.value).toLocaleString()} ${spd.unit}</div>
          <div><span style="color:#94adc4">LAT</span> ${latStr}</div>
          <div><span style="color:#94adc4">LON</span> ${lonStr}</div>
          <div><span style="color:#94adc4">ORB</span> ${formatOrbitNumber(orbital.revolutionNumber)}</div>
          <div><span style="color:#94adc4">SUN</span> ${orbital.isInSunlight ? "☀ Sunlight" : "🌑 Shadow"}</div>
        </div>
      `);
      // An open popup moves with the copy of the station it was opened on.
      // If that copy is no longer in view, it moves to the one nearest the
      // middle of the view.
      if (popupRef.current.isOpen()) {
        const map = mapInstanceRef.current;
        let lon = copyNearest(orbital.lon, popupRef.current.getLatLng().lng);
        if (!map.getBounds().contains([orbital.lat, lon])) lon = copyNearest(orbital.lon, map.getCenter().lng);
        popupRef.current.setLatLng([orbital.lat, lon]);
      }
    }

    if (!initialCenteredRef.current) {
      mapInstanceRef.current.setView(latlng, Math.max(2, mapInstanceRef.current.getMinZoom()));
      initialCenteredRef.current = true;
    }

    // Each track is drawn as unbroken lines across the view, on whichever
    // copies of the world it shows, so it carries on across the date line
    // instead of stopping there.
    const history = pathHistoryRef.current;
    history.push(latlng);
    if (history.length > MAX_PATH_POINTS) history.splice(0, history.length - MAX_PATH_POINTS);
    const past = polylineRef.current;
    if (past) wrap.placePath(past, history, (lines) => past.setLatLngs(lines));

    const future = futurePolylineRef.current;
    if (future) {
      const futurePoints = computeFutureTrack(orbital.lat, orbital.lon, FUTURE_STEPS, FUTURE_STEP_SEC, pathHistoryRef.current);
      wrap.placePath(future, futurePoints, (lines) => future.setLatLngs(lines));
    }
  }, [orbital, distConv, speedConv]);

  // ── Update observer marker + line ─────────────────────────────────────────
  useEffect(() => {
    if (!mapInstanceRef.current) return;
    import("leaflet").then((L) => {
      const wrap = wrapRef.current;
      if (!mapInstanceRef.current || !wrap) return;
      if (!observer) {
        if (obsMarkerRef.current) {
          wrap.forget(obsMarkerRef.current);
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          obsMarkerRef.current.forEach((m: any) => m.remove());
          obsMarkerRef.current = null;
        }
        if (obsLineRef.current) {
          wrap.forget(obsLineRef.current);
          obsLineRef.current.remove();
          obsLineRef.current = null;
        }
        return;
      }

      const obsLatLng: [number, number] = [observer.lat, observer.lon];

      if (!obsMarkerRef.current) {
        const obsIcon = L.divIcon({
          className: "",
          html: `<div style="
            width:12px;height:12px;border-radius:50%;
            background:#4fc3f7;
            box-shadow:0 0 8px 3px rgba(79,195,247,0.6);
            border:1.5px solid #fff;
          "></div>`,
          iconSize: [12, 12],
          iconAnchor: [6, 6],
        });
        // One observer on each copy of the world.
        obsMarkerRef.current = WORLD_OFFSETS.map((offset) => {
          const marker = L.marker([observer.lat, observer.lon + offset], { icon: obsIcon }).addTo(mapInstanceRef.current);
          marker.bindTooltip("Observer", { className: "tdrs-label", direction: "top" });
          return marker;
        });
      }
      const obsMarkers = obsMarkerRef.current;
      wrap.place(obsMarkers, copiesOfPoint(observer.lat, observer.lon), (at) =>
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        obsMarkers.forEach((m: any, i: number) => m.setLatLng(at[i]))
      );

      // Line from observer to ISS sub-point, the short way round, on each copy.
      if (orbital) {
        const issLatLng: [number, number] = [orbital.lat, orbital.lon];
        if (!obsLineRef.current) {
          obsLineRef.current = L.polyline([], {
            color: "#ffffff", weight: 1, opacity: 0.4, dashArray: "4 4",
          }).addTo(mapInstanceRef.current);
        }
        const obsLine = obsLineRef.current;
        wrap.placePath(obsLine, [obsLatLng, issLatLng], (lines) => obsLine.setLatLngs(lines));
      }
    });
  }, [observer, orbital]);

  // ── Render ─────────────────────────────────────────────────────────────────
  const altDisplay = orbital ? distConv(orbital.altitude) : null;
  const spdDisplay = orbital ? speedConv(orbital.speedKmH) : null;
  const periodMin = orbital ? Math.floor(orbital.period) : 0;
  const periodSec = orbital ? Math.round((orbital.period - periodMin) * 60) : 0;

  return (
    // The layout is in track.css, so that it can change with the screen.
    <div className={`trk-page${mapExpanded ? " is-map-expanded" : ""}`}>
      {/* ── Header ── */}
      <div className="trk-header">
        {/* Phones show the arrow alone, so the link is named for screen readers. */}
        <Link href="/" className="trk-back" aria-label={t("pages.dashboard")}>
          &larr;<span className="trk-back-label"> {t("pages.dashboard")}</span>
        </Link>

        <span className="trk-title">
          {t("pages.groundTrack")}
        </span>

        {orbital && (
          <div className="trk-stats">
            {altDisplay && (
              <span>
                <span style={{ color: "var(--color-accent-cyan)", marginRight: 3 }}>ALT</span>
                {Math.round(altDisplay.value)} {altDisplay.unit}
              </span>
            )}
            {spdDisplay && (
              <span>
                <span style={{ color: "var(--color-accent-cyan)", marginRight: 3 }}>SPD</span>
                {Math.round(spdDisplay.value).toLocaleString()} {spdDisplay.unit}
              </span>
            )}
            <span>{Math.abs(orbital.lat).toFixed(2)}°{orbital.lat >= 0 ? "N" : "S"}</span>
            <span>{Math.abs(orbital.lon).toFixed(2)}°{orbital.lon >= 0 ? "E" : "W"}</span>
          </div>
        )}

        <div className="trk-status">
          <div style={{
            width: 6, height: 6, borderRadius: "50%",
            background: connected ? "var(--color-accent-green)" : "var(--color-accent-red)",
            boxShadow: connected ? "0 0 6px var(--color-accent-green)" : "none",
          }} />
          <span className="trk-status-label">
            {connected ? t("pages.live") : t("pages.offline")}
          </span>
        </div>
      </div>

      {/* ── Body: two columns; on a phone, the map above the cards ── */}
      <div className="trk-body">
        {/* ── Left column: data cards ── */}
        <div className="trk-cards">

          {/* 1. Current Position Card */}
          <Card>
            <CardHeader title="CURRENT POSITION" badge={
              orbital ? (
                <span className="trk-sm" style={{
                  fontSize: 8, color: "var(--color-accent-green)",
                  letterSpacing: "0.08em",
                }}>LIVE</span>
              ) : null
            } />
            <CardBody>
              {orbital ? (() => {
                const { latStr, lonStr } = formatLatLon(orbital.lat, orbital.lon);
                const alt = distConv(orbital.altitude);
                const spd = speedConv(orbital.speedKmH);
                return (
                  <>
                    <Row label="LATITUDE"  value={latStr} />
                    <Row label="LONGITUDE" value={lonStr} />
                    <Divider />
                    <Row label="ALTITUDE"  value={`${alt.value.toFixed(1)} ${alt.unit}`} />
                    <Row label="SPEED"     value={`${Math.round(spd.value).toLocaleString()} ${spd.unit}`} />
                    <Row label="HEADING"   value={formatAzimuth(orbital.velocity > 0 ? 90 : 270)} />
                    <Divider />
                    <Row label="ORBIT #"   value={formatOrbitNumber(orbital.revolutionNumber)} />
                    <Row label="BETA ANGLE" value={`${orbital.betaAngle.toFixed(1)}°`} />
                    <Row label="INCLINATION" value={`${orbital.inclination.toFixed(2)}°`} />
                  </>
                );
              })() : (
                <span className="trk-md" style={{ fontSize: 10, color: "var(--color-text-muted)" }}>{t("common.loading")}</span>
              )}
            </CardBody>
          </Card>

          {/* 2. Orbital Elements Card */}
          <Card>
            <CardHeader title="ORBITAL ELEMENTS" />
            <CardBody>
              {orbital ? (() => {
                const apo = distConv(orbital.apoapsis);
                const peri = distConv(orbital.periapsis);
                return (
                  <>
                    <Row label="APOAPSIS"     value={`${apo.value.toFixed(1)} ${apo.unit}`} />
                    <Row label="PERIAPSIS"    value={`${peri.value.toFixed(1)} ${peri.unit}`} />
                    <Divider />
                    <Row label="INCLINATION"  value={`${orbital.inclination.toFixed(3)}°`} />
                    <Row label="ECCENTRICITY" value={orbital.eccentricity.toFixed(6)} />
                    <Row label="PERIOD"       value={`${periodMin}m ${periodSec}s`} />
                    <Row label="VELOCITY"     value={`${orbital.velocity.toFixed(3)} km/s`} />
                  </>
                );
              })() : (
                <span className="trk-md" style={{ fontSize: 10, color: "var(--color-text-muted)" }}>{t("common.loading")}</span>
              )}
            </CardBody>
          </Card>

          {/* 3. Day/Night Status Card */}
          <Card>
            <CardHeader title="DAY / NIGHT STATUS" />
            <CardBody>
              {orbital ? (
                <>
                  <div style={{
                    display: "flex", alignItems: "center", gap: 8, marginBottom: 8,
                  }}>
                    <div style={{
                      width: 10, height: 10, borderRadius: "50%",
                      background: orbital.isInSunlight ? "#fbbf24" : "#818cf8",
                      boxShadow: orbital.isInSunlight
                        ? "0 0 8px 3px rgba(251,191,36,0.5)"
                        : "0 0 6px 2px rgba(129,140,248,0.4)",
                    }} />
                    <span className="trk-md" style={{
                      color: orbital.isInSunlight ? "#fbbf24" : "#818cf8",
                      fontSize: 11, letterSpacing: "0.06em",
                    }}>
                      {orbital.isInSunlight ? t("pages.inDaylight") : t("pages.inShadow")}
                    </span>
                  </div>
                  {orbital.isInSunlight && orbital.sunsetIn !== null && (
                    <Row label={t("pages.sunsetIn")} value={formatSeconds(orbital.sunsetIn)} />
                  )}
                  {!orbital.isInSunlight && orbital.sunriseIn !== null && (
                    <Row label={t("pages.sunriseIn")} value={formatSeconds(orbital.sunriseIn)} />
                  )}
                  <Divider />
                  <Row label="BETA ANGLE" value={`${orbital.betaAngle.toFixed(1)}°`} />
                  <div className="trk-sm" style={{ fontSize: 9, color: "var(--color-text-muted)", marginTop: 4, lineHeight: 1.5 }}>
                    {Math.abs(orbital.betaAngle) > 60
                      ? "High beta — long eclipse-free periods"
                      : Math.abs(orbital.betaAngle) > 30
                        ? "Moderate beta — normal eclipse cycles"
                        : "Low beta — frequent short eclipses"}
                  </div>
                </>
              ) : (
                <span className="trk-md" style={{ fontSize: 10, color: "var(--color-text-muted)" }}>{t("common.loading")}</span>
              )}
            </CardBody>
          </Card>

          {/* 4. Observer Location Card */}
          <Card>
            <CardHeader title="OBSERVER LOCATION" />
            <CardBody>
              <button
                className="trk-btn"
                onClick={handleUseMyLocation}
                style={{
                  width: "100%",
                  padding: "5px 0",
                  background: "rgba(0,229,255,0.08)",
                  border: "1px solid rgba(0,229,255,0.3)",
                  borderRadius: 3,
                  color: "var(--color-accent-cyan)",
                  fontSize: 10,
                  letterSpacing: "0.06em",
                  cursor: "pointer",
                  fontFamily: "var(--font-jetbrains-mono), monospace",
                  marginBottom: 8,
                }}
              >
                ⊕ USE MY LOCATION
              </button>

              <div style={{ display: "flex", gap: 4, marginBottom: 8 }}>
                <input
                  className="trk-input"
                  type="text"
                  placeholder="Lat (e.g. 43.65)"
                  aria-label="Latitude"
                  {...placeInputProps}
                  value={obsInputLat}
                  onChange={(e) => setObsInputLat(e.target.value)}
                  style={{
                    flex: 1, padding: "4px 6px",
                    background: "#0d1117",
                    border: "1px solid rgba(0,229,255,0.2)",
                    borderRadius: 3,
                    color: "var(--color-text-primary)",
                    fontSize: 10,
                    fontFamily: "var(--font-jetbrains-mono), monospace",
                    outline: "none",
                  }}
                />
                <input
                  className="trk-input"
                  type="text"
                  placeholder="Lon (e.g. -79.38)"
                  aria-label="Longitude"
                  {...placeInputProps}
                  value={obsInputLon}
                  onChange={(e) => setObsInputLon(e.target.value)}
                  style={{
                    flex: 1, padding: "4px 6px",
                    background: "#0d1117",
                    border: "1px solid rgba(0,229,255,0.2)",
                    borderRadius: 3,
                    color: "var(--color-text-primary)",
                    fontSize: 10,
                    fontFamily: "var(--font-jetbrains-mono), monospace",
                    outline: "none",
                  }}
                />
                <button
                  className="trk-btn"
                  onClick={handleManualSet}
                  style={{
                    padding: "4px 8px",
                    background: "rgba(0,229,255,0.08)",
                    border: "1px solid rgba(0,229,255,0.3)",
                    borderRadius: 3,
                    color: "var(--color-accent-cyan)",
                    fontSize: 9,
                    cursor: "pointer",
                    fontFamily: "var(--font-jetbrains-mono), monospace",
                    whiteSpace: "nowrap",
                  }}
                >
                  SET
                </button>
              </div>

              {/* Altitude input with unit selector */}
              <div style={{ display: "flex", gap: 4, marginBottom: 8, alignItems: "center" }}>
                <span className="trk-sm" style={{
                  fontSize: 9,
                  color: "var(--color-text-muted)",
                  letterSpacing: "0.06em",
                  minWidth: 54,
                }}>
                  ALTITUDE
                </span>
                <input
                  className="trk-input"
                  type="text"
                  placeholder={altUnit === "ft" ? "e.g. 2300" : "e.g. 700"}
                  aria-label="Altitude"
                  {...placeInputProps}
                  value={obsInputAlt}
                  onChange={(e) => setObsInputAlt(e.target.value)}
                  style={{
                    flex: 1, padding: "4px 6px",
                    background: "#0d1117",
                    border: "1px solid rgba(0,229,255,0.2)",
                    borderRadius: 3,
                    color: "var(--color-text-primary)",
                    fontSize: 10,
                    fontFamily: "var(--font-jetbrains-mono), monospace",
                    outline: "none",
                  }}
                />
                <div style={{ display: "flex", gap: 0 }}>
                  <button
                    className="trk-btn trk-unit-btn"
                    onClick={() => handleAltUnitChange("m")}
                    style={{
                      padding: "4px 8px",
                      background: altUnit === "m" ? "rgba(0,229,255,0.15)" : "transparent",
                      // No right edge: the "ft" button supplies it. Written without the
                      // `border` shorthand, which would put the edge back on a redraw.
                      borderStyle: "solid",
                      borderWidth: "1px 0 1px 1px",
                      borderColor: altUnit === "m" ? "var(--color-accent-cyan)" : "rgba(0,229,255,0.2)",
                      borderRadius: "3px 0 0 3px",
                      color: altUnit === "m" ? "var(--color-accent-cyan)" : "var(--color-text-muted)",
                      fontSize: 9,
                      cursor: "pointer",
                      fontFamily: "var(--font-jetbrains-mono), monospace",
                      fontWeight: altUnit === "m" ? 700 : 400,
                    }}
                  >
                    m
                  </button>
                  <button
                    className="trk-btn trk-unit-btn"
                    onClick={() => handleAltUnitChange("ft")}
                    style={{
                      padding: "4px 8px",
                      background: altUnit === "ft" ? "rgba(0,229,255,0.15)" : "transparent",
                      border: `1px solid ${altUnit === "ft" ? "var(--color-accent-cyan)" : "rgba(0,229,255,0.2)"}`,
                      borderRadius: "0 3px 3px 0",
                      color: altUnit === "ft" ? "var(--color-accent-cyan)" : "var(--color-text-muted)",
                      fontSize: 9,
                      cursor: "pointer",
                      fontFamily: "var(--font-jetbrains-mono), monospace",
                      fontWeight: altUnit === "ft" ? 700 : 400,
                    }}
                  >
                    ft
                  </button>
                </div>
              </div>

              {geoError && (
                <div className="trk-sm" style={{ fontSize: 9, color: "var(--color-accent-red)", marginBottom: 6 }}>
                  {geoError}
                </div>
              )}

              {observer && (
                <>
                  <Divider />
                  <Row
                    label="OBSERVER"
                    value={`${Math.abs(observer.lat).toFixed(3)}° ${observer.lat >= 0 ? "N" : "S"}, ${Math.abs(observer.lon).toFixed(3)}° ${observer.lon >= 0 ? "E" : "W"}`}
                  />
                  {obsValues && (
                    <>
                      {(() => {
                        const d = distConv(obsValues.distKm);
                        return <Row label="DIST TO ISS TRACK" value={`${Math.round(d.value).toLocaleString()} ${d.unit}`} />;
                      })()}
                      <Row
                        label="ELEVATION"
                        value={`${obsValues.elevDeg.toFixed(1)}°`}
                        valueColor={obsValues.aboveHorizon ? "var(--color-accent-green)" : "var(--color-text-muted)"}
                      />
                      <Row
                        label="VISIBLE NOW"
                        value={obsValues.visible ? "YES" : "NO"}
                        valueColor={obsValues.visible ? "var(--color-accent-green)" : "var(--color-text-muted)"}
                      />
                    </>
                  )}
                </>
              )}
            </CardBody>
          </Card>

          {/* Telescope Control Card (ASCOM Alpaca) */}
          <Card>
            <CardHeader title="TELESCOPE CONTROL" badge={
              <span className="trk-sm" style={{ fontSize: 8, color: "var(--color-text-muted)" }}>ASCOM ALPACA</span>
            } />
            <CardBody>
              <p className="trk-md" style={{ fontSize: 10, color: "var(--color-text-muted)", marginBottom: 10, lineHeight: 1.5 }}>
                Point any ASCOM Alpaca-compatible telescope at the ISS. Works with the ASCOM Platform (Windows), INDIGO (macOS/Linux), or direct Alpaca servers (Celestron, Sky-Watcher, iOptron, SeeStar, etc.).
              </p>

              {/* Connection form */}
              <div style={{ display: "flex", gap: 6, marginBottom: 8 }}>
                <input
                  className="trk-input"
                  type="text"
                  value={telescopeHost}
                  onChange={(e) => setTelescopeHost(e.target.value)}
                  placeholder="host:port (e.g. 192.168.1.100:11111)"
                  aria-label="Telescope host and port"
                  inputMode="url"
                  autoCapitalize="off"
                  autoCorrect="off"
                  spellCheck={false}
                  disabled={telescopeStatus !== "disconnected"}
                  style={{
                    flex: 1,
                    padding: "5px 8px",
                    background: "var(--color-bg-secondary)",
                    border: "1px solid var(--color-border-subtle)",
                    borderRadius: 3,
                    color: "var(--color-text-primary)",
                    fontFamily: "var(--font-jetbrains-mono, monospace)",
                    fontSize: 10,
                  }}
                />
                {telescopeStatus === "disconnected" ? (
                  <button
                    className="trk-btn"
                    onClick={handleTelescopeConnect}
                    style={{
                      padding: "5px 12px",
                      background: "rgba(0,229,255,0.15)",
                      border: "1px solid var(--color-accent-cyan)",
                      borderRadius: 3,
                      color: "var(--color-accent-cyan)",
                      fontSize: 10,
                      fontWeight: 700,
                      letterSpacing: "0.05em",
                      cursor: "pointer",
                      fontFamily: "inherit",
                    }}
                  >
                    CONNECT
                  </button>
                ) : (
                  <button
                    className="trk-btn"
                    onClick={handleTelescopeDisconnect}
                    style={{
                      padding: "5px 12px",
                      background: "rgba(255,61,61,0.15)",
                      border: "1px solid var(--color-accent-red)",
                      borderRadius: 3,
                      color: "var(--color-accent-red)",
                      fontSize: 10,
                      fontWeight: 700,
                      letterSpacing: "0.05em",
                      cursor: "pointer",
                      fontFamily: "inherit",
                    }}
                  >
                    DISCONNECT
                  </button>
                )}
              </div>

              {/* Status indicator */}
              <div style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                padding: "5px 8px",
                background: "var(--color-bg-secondary)",
                border: "1px solid var(--color-border-subtle)",
                borderRadius: 3,
                marginBottom: 8,
              }}>
                <div
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: "50%",
                    background:
                      telescopeStatus === "connected" ? "#00ff88" :
                      telescopeStatus === "slewing"   ? "#00e5ff" :
                      telescopeStatus === "connecting" ? "#ffaa00" :
                      "#444",
                    boxShadow: telescopeStatus !== "disconnected"
                      ? `0 0 6px 1px ${
                          telescopeStatus === "connected" ? "#00ff88" :
                          telescopeStatus === "slewing" ? "#00e5ff" :
                          "#ffaa00"
                        }`
                      : "none",
                  }}
                />
                <span className="trk-md" style={{ fontSize: 10, color: "var(--color-text-primary)", fontWeight: 600, letterSpacing: "0.1em" }}>
                  {telescopeStatus.toUpperCase()}
                </span>
                {alpacaState?.slewing && telescopeStatus !== "slewing" && (
                  <span className="trk-sm" style={{ fontSize: 9, color: "var(--color-accent-cyan)", marginLeft: "auto" }}>
                    SLEWING
                  </span>
                )}
              </div>

              {/* Topocentric position readout */}
              {topo && telescopeStatus !== "disconnected" && (
                <div className="trk-md" style={{ marginBottom: 8, fontSize: 10, color: "var(--color-text-muted)" }}>
                  <div style={{ display: "flex", justifyContent: "space-between" }}>
                    <span>RA</span>
                    <span style={{ color: "var(--color-accent-cyan)", fontVariantNumeric: "tabular-nums" }}>
                      {formatRA(topo.ra)}
                    </span>
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between" }}>
                    <span>Dec</span>
                    <span style={{ color: "var(--color-accent-cyan)", fontVariantNumeric: "tabular-nums" }}>
                      {formatDec(topo.dec)}
                    </span>
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between" }}>
                    <span>Elevation</span>
                    <span style={{
                      color: topo.elevation > 10 ? "var(--color-accent-green)" : topo.elevation > 0 ? "var(--color-accent-orange)" : "var(--color-text-muted)",
                      fontVariantNumeric: "tabular-nums",
                    }}>
                      {topo.elevation.toFixed(1)}°
                    </span>
                  </div>
                </div>
              )}

              {/* Error message */}
              {telescopeError && (
                <div className="trk-sm" style={{
                  padding: "4px 6px",
                  background: "rgba(255,61,61,0.1)",
                  border: "1px solid rgba(255,61,61,0.3)",
                  borderRadius: 3,
                  color: "var(--color-accent-red)",
                  fontSize: 9,
                  marginBottom: 8,
                  fontFamily: "var(--font-jetbrains-mono, monospace)",
                }}>
                  {telescopeError}
                </div>
              )}

              {/* Action buttons */}
              <div className="trk-actions" style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                <button
                  className="trk-btn"
                  onClick={handleGoto}
                  disabled={telescopeStatus !== "connected" || !topo}
                  style={{
                    flex: 1,
                    padding: "5px 8px",
                    background: telescopeStatus === "connected" && topo ? "rgba(0,255,136,0.15)" : "var(--color-bg-secondary)",
                    border: `1px solid ${telescopeStatus === "connected" && topo ? "var(--color-accent-green)" : "var(--color-border-subtle)"}`,
                    borderRadius: 3,
                    color: telescopeStatus === "connected" && topo ? "var(--color-accent-green)" : "var(--color-text-muted)",
                    fontSize: 10,
                    fontWeight: 700,
                    letterSpacing: "0.05em",
                    cursor: telescopeStatus === "connected" && topo ? "pointer" : "not-allowed",
                    fontFamily: "inherit",
                  }}
                >
                  GOTO ISS
                </button>
                <button
                  className="trk-btn"
                  onClick={handleTrackToggle}
                  disabled={telescopeStatus !== "connected"}
                  style={{
                    flex: 1,
                    padding: "5px 8px",
                    background: isTracking ? "rgba(255,140,0,0.15)" : "rgba(0,229,255,0.15)",
                    border: `1px solid ${isTracking ? "var(--color-accent-orange)" : "var(--color-accent-cyan)"}`,
                    borderRadius: 3,
                    color: isTracking ? "var(--color-accent-orange)" : "var(--color-accent-cyan)",
                    fontSize: 10,
                    fontWeight: 700,
                    letterSpacing: "0.05em",
                    cursor: telescopeStatus === "connected" ? "pointer" : "not-allowed",
                    opacity: telescopeStatus === "connected" ? 1 : 0.4,
                    fontFamily: "inherit",
                  }}
                >
                  {isTracking ? "STOP TRACK" : "TRACK"}
                </button>
                <button
                  className="trk-btn"
                  onClick={handleAutoFollowToggle}
                  disabled={telescopeStatus === "disconnected"}
                  title="Continuously re-slew the telescope to follow the ISS while it's above 10° elevation. Telescope tracking should also be enabled."
                  style={{
                    flex: 1,
                    padding: "5px 8px",
                    background: autoFollow ? "rgba(0,255,136,0.20)" : "var(--color-bg-secondary)",
                    border: `1px solid ${autoFollow ? "var(--color-accent-green)" : "var(--color-border-subtle)"}`,
                    borderRadius: 3,
                    color: autoFollow ? "var(--color-accent-green)" : "var(--color-text-muted)",
                    fontSize: 10,
                    fontWeight: 700,
                    letterSpacing: "0.05em",
                    cursor: telescopeStatus !== "disconnected" ? "pointer" : "not-allowed",
                    opacity: telescopeStatus !== "disconnected" ? 1 : 0.4,
                    fontFamily: "inherit",
                  }}
                >
                  {autoFollow
                    ? autoFollowStatus === "following"
                      ? "FOLLOW ●"
                      : "FOLLOW …"
                    : "FOLLOW"}
                </button>
                <button
                  className="trk-btn"
                  onClick={handleAbort}
                  disabled={telescopeStatus === "disconnected"}
                  style={{
                    flex: 1,
                    padding: "5px 8px",
                    background: "rgba(255,61,61,0.15)",
                    border: "1px solid var(--color-accent-red)",
                    borderRadius: 3,
                    color: "var(--color-accent-red)",
                    fontSize: 10,
                    fontWeight: 700,
                    letterSpacing: "0.05em",
                    cursor: telescopeStatus !== "disconnected" ? "pointer" : "not-allowed",
                    opacity: telescopeStatus !== "disconnected" ? 1 : 0.4,
                    fontFamily: "inherit",
                  }}
                >
                  ABORT
                </button>
              </div>
              {autoFollow && (
                <div className="trk-sm" style={{ fontSize: 9, color: "var(--color-text-muted)", marginTop: 4 }}>
                  {autoFollowStatus === "following"
                    ? "Auto-follow active — re-slewing every 2s"
                    : autoFollowStatus === "waiting"
                      ? "Auto-follow armed — waiting for ISS above 10° elevation"
                      : "Auto-follow idle"}
                </div>
              )}
            </CardBody>
          </Card>

          {/* 5. Next Passes Card */}
          <Card>
            <CardHeader title="NEXT PASSES" badge={
              observer
                ? <span className="trk-sm" style={{ fontSize: 8, color: "var(--color-text-muted)" }}>
                    {observer.lat.toFixed(2)}°, {observer.lon.toFixed(2)}°
                  </span>
                : null
            } />
            <CardBody>
              {!observer ? (
                <span className="trk-md" style={{ fontSize: 10, color: "var(--color-text-muted)" }}>
                  Set observer location above to see upcoming passes.
                </span>
              ) : passesLoading ? (
                <span className="trk-md" style={{ fontSize: 10, color: "var(--color-text-muted)" }}>Computing passes…</span>
              ) : passesError ? (
                <span className="trk-sm" style={{ fontSize: 9, color: "var(--color-accent-red)" }}>Error: {passesError}</span>
              ) : passes && passes.length > 0 ? (
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  {passes.map((p) => {
                    const isBright = p.magnitude < -2;
                    // A server from before the list gave the answer sends none.
                    const words = p.visibility ? visibilityWords(p.visibility) : null;
                    const seen = words?.seen ?? null;
                    return (
                      <button
                        key={p.riseTime}
                        type="button"
                        className={`trk-pass${isBright ? " is-bright" : ""}`}
                        onClick={() => setOpenPass(p)}
                        aria-haspopup="dialog"
                        aria-label={
                          `Pass at ${formatPassTime(p.riseTime)}, max ${p.maxElevation.toFixed(0)} degrees` +
                          `${words ? `, ${words.headline.toLowerCase()}${words.reason ? ` (${words.reason})` : ""}` : ""}. Show details.`
                        }
                      >
                        <span style={{
                          display: "flex", justifyContent: "space-between",
                          alignItems: "center", marginBottom: 3,
                        }}>
                          <span className="trk-md" style={{
                            fontSize: 10,
                            color: isBright ? "var(--color-accent-yellow)" : "var(--color-text-primary)",
                            letterSpacing: "0.04em",
                          }}>
                            {isBright ? "★ " : ""}{formatPassTime(p.riseTime)}
                          </span>
                          <span className="trk-sm" style={{
                            fontSize: 9,
                            background: p.quality === "bright" ? "rgba(255,214,0,0.15)" :
                                        p.quality === "good" ? "rgba(0,255,136,0.1)" :
                                        "rgba(148,173,196,0.1)",
                            color: p.quality === "bright" ? "var(--color-accent-yellow)" :
                                   p.quality === "good" ? "var(--color-accent-green)" :
                                   "var(--color-text-muted)",
                            padding: "1px 5px", borderRadius: 2,
                            letterSpacing: "0.06em",
                          }}>
                            {p.quality.toUpperCase()}
                          </span>
                        </span>
                        {seen && (
                          <span className={`trk-sm trk-pass-seen is-${seen}`} style={{ fontSize: 9 }}>
                            <span className="trk-pass-seen-dot" aria-hidden="true" />
                            {visibilityLine(p.visibility).toUpperCase()}
                          </span>
                        )}
                        <span className="trk-sm" style={{ display: "flex", gap: 12, fontSize: 9, color: "var(--color-text-muted)" }}>
                          <span>MAX <span style={{ color: "var(--color-text-primary)" }}>{p.maxElevation.toFixed(0)}°</span></span>
                          <span>DUR <span style={{ color: "var(--color-text-primary)" }}>{formatDuration(p.riseTime, p.setTime)}</span></span>
                          <span>MAG <span style={{ color: "var(--color-text-primary)" }}>{p.magnitude.toFixed(1)}</span></span>
                        </span>
                        <span className="trk-sm" style={{
                          display: "flex", justifyContent: "space-between", gap: 8,
                          fontSize: 8, color: "var(--color-text-muted)", marginTop: 2,
                        }}>
                          <span>Rise {formatAzimuth(p.riseAzimuth)} → Set {formatAzimuth(p.setAzimuth)}</span>
                          <span className="trk-pass-more" aria-hidden="true">DETAILS ›</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <span className="trk-md" style={{ fontSize: 10, color: "var(--color-text-muted)" }}>No passes found.</span>
              )}
            </CardBody>
          </Card>

          {/* 6. ISS Systems Summary Card */}
          {telemetry && (
            <Card>
              <CardHeader title="SYSTEMS SUMMARY" />
              <CardBody>
                <Row label="POWER GEN"    value={`${telemetry.powerKw.toFixed(1)} kW`} />
                <Row label="ATT MODE"     value={telemetry.attitudeMode} />
                <Row label="STATION MODE" value={telemetry.attitude.stationMode} />
                <Row label="CABIN TEMP"   value={`${telemetry.temperatureC.toFixed(1)} °C`} />
                <Row label="CABIN PRES"   value={`${telemetry.pressurePsi.toFixed(2)} psi`} />
                <Row label="O₂ CONC"      value={`${telemetry.oxygenPercent.toFixed(1)}%`} />
              </CardBody>
            </Card>
          )}
        </div>

        {/* ── Right column: map ── */}
        <div className="trk-map">
          <div ref={mapRef} className="trk-map-canvas" />

          {/* Phones only: give the whole screen to the map, or hand it back. */}
          <button
            type="button"
            className="trk-map-expand"
            onClick={() => setMapExpanded((v) => !v)}
            aria-pressed={mapExpanded}
            aria-label={mapExpanded ? "Show data panels" : "Expand map"}
          >
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              {mapExpanded
                ? <path d="M6 2v4H2M10 2v4h4M6 14v-4H2M10 14v-4h4" />
                : <path d="M2 6V2h4M14 6V2h-4M2 10v4h4M14 10v4h-4" />}
            </svg>
          </button>

          {/* Map legend: bottom-right, always open. On a phone it sits behind a
              button at the top, where the map's credits do not cover it. */}
          <div className={`trk-legend${legendOpen ? " is-open" : ""}`}>
            <button
              type="button"
              className="trk-legend-toggle"
              onClick={() => setLegendOpen((v) => !v)}
              aria-expanded={legendOpen}
              aria-controls="trk-legend-body"
            >
              LEGEND
            </button>
            <div className="trk-legend-body" id="trk-legend-body">
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <div style={{ width: 10, height: 10, borderRadius: "50%", background: "#ff3d3d", boxShadow: "0 0 6px rgba(255,61,61,0.6)", border: "1px solid #fff" }} />
              <span>ISS</span>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <svg width="20" height="6">
                <line x1="0" y1="3" x2="20" y2="3" stroke="#ffd600" strokeWidth="2.5" strokeOpacity="0.9" />
              </svg>
              <span>Past track</span>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <svg width="20" height="6">
                <line x1="0" y1="3" x2="20" y2="3" stroke="#ffd600" strokeWidth="2" strokeOpacity="0.6" strokeDasharray="4 3" />
              </svg>
              <span>Future track (~90 min)</span>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <svg width="20" height="12">
                <ellipse cx="10" cy="6" rx="8" ry="5" stroke="#00e5ff" strokeWidth="1" strokeOpacity="0.2" fill="#00e5ff" fillOpacity="0.05" />
              </svg>
              <span>TDRS coverage</span>
            </div>
            {observer && (
              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <div style={{ width: 8, height: 8, borderRadius: "50%", background: "#4fc3f7", border: "1px solid #fff" }} />
                <span>Observer</span>
              </div>
            )}
            </div>
          </div>
        </div>
      </div>

      {/* Leaflet CSS overrides */}
      <style>{`
        .leaflet-popup-content-wrapper {
          background: #0f1621 !important;
          border: 1px solid rgba(0,229,255,0.25) !important;
          border-radius: 4px !important;
          box-shadow: 0 0 16px rgba(0,229,255,0.15) !important;
          color: #e8f0fe !important;
        }
        .leaflet-popup-tip { background: #0f1621 !important; }
        .leaflet-popup-content { margin: 8px 12px !important; }
        .tdrs-label {
          background: rgba(13,17,23,0.75) !important;
          border: 1px solid rgba(0,229,255,0.2) !important;
          border-radius: 3px !important;
          color: rgba(0,229,255,0.6) !important;
          font-family: var(--font-jetbrains-mono), monospace !important;
          font-size: 9px !important;
          letter-spacing: 0.06em !important;
          padding: 2px 5px !important;
          white-space: nowrap !important;
          box-shadow: none !important;
        }
        .tdrs-label::before { display: none !important; }
      `}</style>

      <PassDetailModal
        pass={openPass}
        observer={observer}
        minElev={passesMinElev}
        onClose={() => setOpenPass(null)}
      />
    </div>
  );
}
