"use client";

import { useEffect, useRef, useCallback, type RefObject } from "react";
import Link from "next/link";
import PanelFrame from "@/components/shared/PanelFrame";
import type { OrbitalState } from "@/lib/types";
import { useLocale } from "@/context/LocaleContext";
import { useTime } from "@/context/TimeContext";
import { appendTrailPoint, type TrailPoint } from "@/lib/ground-trail";
import {
  COVER_FROM,
  COVER_TO,
  WORLD_OFFSETS,
  WorldFollower,
  copiesOfPoint,
  minZoomForWidth,
} from "@/lib/map-wrap";

// ── Sub-solar point & terminator helpers ──────────────────────────────────────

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

/**
 * For a given longitude, find the two latitudes where the solar elevation
 * equals `elevRad`. Returns the northern and southern intersection or null
 * if the sun never reaches that elevation at this longitude.
 *
 * Equation: sin(elev) = sin(dec)·sin(lat) + cos(dec)·cos(lat)·cos(H)
 * where H = lon - sunLon (hour angle)
 *
 * Rewrite as: a·sin(lat) + b·cos(lat) = c
 *   a = sin(dec)
 *   b = cos(dec)·cos(H)
 *   c = sin(elev)
 *
 * Solution: lat = arcsin(c / R) - phi
 *   R = sqrt(a² + b²)
 *   phi = atan2(b, a)
 * gives one solution; the other is π - (arcsin + phi).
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

  if (R < 1e-9) {
    // Sun at the horizon at this longitude (shouldn't happen with realistic inputs)
    return 0;
  }

  const ratio = c / R;
  if (ratio > 1) {
    // Sun never reaches this high at this longitude → no terminator crossing.
    // This means the whole meridian is in shadow (return -90 = fully dark).
    return -90;
  }
  if (ratio < -1) {
    // Sun never falls this low → the whole meridian is in daylight (return +90).
    return 90;
  }

  const phi = Math.atan2(b, a);
  // arcsin returns the principal value; pick whichever branch gives the
  // terminator on the expected hemisphere based on sun declination sign.
  const lat1 = Math.asin(ratio) - phi;
  const lat2 = Math.PI - Math.asin(ratio) - phi;

  // Normalize both to [-π, π]
  const norm = (x: number) => {
    while (x > Math.PI) x -= 2 * Math.PI;
    while (x < -Math.PI) x += 2 * Math.PI;
    return x;
  };
  const l1 = norm(lat1);
  const l2 = norm(lat2);

  // The "right" terminator latitude is the one closer to the sun's declination
  // (on the same hemisphere). Actually, for building a continuous polygon that
  // separates day and night, we want a single-valued curve — pick the solution
  // whose hemisphere is opposite the pole that's in perpetual shadow.
  // If sun is in northern hemisphere (dec>0), south pole is in shadow,
  // so the terminator curve goes through negative (southern) latitudes at
  // longitudes antipodal to the sun. Pick the latitude that varies smoothly.
  //
  // Simplest approach: return the latitude with the smaller absolute value
  // (i.e., the one between poles), as this traces a continuous curve across
  // longitudes.
  return (Math.abs(l1) < Math.abs(l2) ? l1 : l2) * (180 / Math.PI);
}

/**
 * Twilight bands (deg, negative = sun below horizon):
 *  0°     : ground sunset — start of dusk glow
 *  -6°    : civil twilight ends — sky darkening
 *  -12°   : nautical twilight ends
 *  -18°   : astronomical twilight ends — true darkness (ISS enters shadow
 *           cone at roughly this threshold since ground must be ~20° below
 *           the sun for a 408 km altitude spacecraft to lose illumination)
 *
 * For the ISS tracker, we draw stacked polygons so the night side fades
 * in gradually from the ground sunset terminator out to full darkness at
 * the ISS-altitude terminator. Day/dusk bands are semi-transparent; the
 * fully-dark band at -18° reaches full darkness.
 */
const TWILIGHT_BANDS = [
  { elevDeg: 0, opacity: 0.1 },    // Ground sunset — thin dusk
  { elevDeg: -6, opacity: 0.1 },   // Civil twilight
  { elevDeg: -12, opacity: 0.1 },  // Nautical twilight
  { elevDeg: -18, opacity: 0.15 }, // Astronomical — beyond this ISS is in shadow too
];

/** Build a single night polygon for a specified solar elevation threshold. */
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
    const lat = terminatorLatAtLonAtElevation(lon, subSolar, elevRad);
    terminatorPoints.push([lat, lon]);
  }

  // Sun in northern hemisphere → south pole in shadow (close through south)
  // Sun in southern hemisphere → north pole in shadow (close through north)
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

interface GroundTrackPanelProps {
  orbital: OrbitalState | null;
  /**
   * Render only the map, without the panel frame (used by the new overview).
   * The map then shows exactly one world across its width, sized by the
   * `--map-ratio` CSS variable, and leaves the scroll wheel to the page.
   */
  bare?: boolean;
  /**
   * A trail kept by the page. Without it the map keeps its own, which is lost
   * when the map is taken off the page. With it, the page can keep adding
   * positions while no map is shown, and two maps can draw the same trail.
   */
  trailRef?: RefObject<TrailPoint[]>;
  /**
   * True while nobody is using the page (the wall display says so). A
   * frameless map then goes back to one world centred across its width, so a
   * map someone dragged or zoomed does not stay that way.
   */
  resting?: boolean;
}

/**
 * The size of one unit of what is drawn on the map: one pixel, unless the
 * page sets `--map-mark` (the wall display does, to scale with its screen).
 */
const MARK = "var(--map-mark,1px)";

/** Zoom level at which one copy of the world spans `widthPx` (256 px at zoom 0). */
function worldFitZoom(widthPx: number): number {
  return Math.log2(Math.max(widthPx, 256) / 256);
}

// ISS orbital parameters for future track prediction
const ISS_INCLINATION_DEG = 51.64;
const ORBITAL_PERIOD_SEC = 92 * 60 + 34; // ~5554 seconds
// Earth rotates 360°/86400s = 0.00417°/s. ISS ground track longitude
// shifts westward at this rate as Earth rotates beneath the orbit.
const EARTH_ROTATION_DEG_PER_SEC = 360 / 86400;
const FUTURE_STEPS = 180; // 180 steps × 30s = 90 minutes
const FUTURE_STEP_SEC = 30;

export default function GroundTrackPanel({ orbital, bare = false, trailRef, resting = false }: GroundTrackPanelProps) {
  const { t } = useLocale();
  // The dashboard clock: the replay time during replay, so the day and night
  // shading and the sun are drawn for the moment being shown.
  const { getCurrentTime } = useTime();
  const mapRef = useRef<HTMLDivElement>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const mapInstanceRef = useRef<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const markerRef = useRef<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const pastPolylineRef = useRef<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const futurePolylineRef = useRef<any>(null);
  // Stacked twilight polygon refs (one per band)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const twilightPolygonRefs = useRef<any[]>([]);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sunMarkerRef = useRef<any>(null);
  const terminatorIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  // Redraws the shading and the sun for a given time; set once the map exists.
  const drawTerminatorRef = useRef<((date: Date) => void) | null>(null);
  // Keeps everything drawn on the copies of the world around the view.
  const wrapRef = useRef<WorldFollower | null>(null);
  const terminatorDrawnForRef = useRef(0);
  const pathHistoryRef = useRef<TrailPoint[]>([]);
  const initialCenteredRef = useRef(false);

  // Compute predicted future track from current position
  const computeFutureTrack = useCallback(
    (lat: number, lon: number): [number, number][] => {
      const incRad = (ISS_INCLINATION_DEG * Math.PI) / 180;
      const omega = (2 * Math.PI) / ORBITAL_PERIOD_SEC; // orbital angular velocity

      // Solve for initial orbital phase from current latitude
      const sinLat = Math.sin((lat * Math.PI) / 180);
      const clampedSin = Math.max(-1, Math.min(1, sinLat / Math.sin(incRad)));
      let phase = Math.asin(clampedSin);
      // If heading south (lat decreasing), use the other half of the sine wave
      if (pathHistoryRef.current.length >= 2) {
        const prev = pathHistoryRef.current[pathHistoryRef.current.length - 2];
        if (prev[0] > lat) phase = Math.PI - phase;
      }

      // Compute the longitude of the ascending node from current position
      // The ground track longitude at any phase is:
      //   lon = ascending_node_lon + atan2(cos(inc)*sin(phase), cos(phase))
      // So ascending_node_lon = lon - atan2(cos(inc)*sin(phase), cos(phase))
      const lonOffset = Math.atan2(
        Math.cos(incRad) * Math.sin(phase),
        Math.cos(phase)
      ) * (180 / Math.PI);
      const ascendingNodeLon = lon - lonOffset;

      const points: [number, number][] = [];
      for (let i = 1; i <= FUTURE_STEPS; i++) {
        const dt = i * FUTURE_STEP_SEC;
        const futurePhase = phase + omega * dt;

        // Latitude from orbital phase
        const futureLat =
          Math.asin(Math.sin(incRad) * Math.sin(futurePhase)) *
          (180 / Math.PI);

        // Longitude: ascending node drifts west due to Earth rotation
        const futureNodeLon = ascendingNodeLon - EARTH_ROTATION_DEG_PER_SEC * dt;
        const futureLonOffset = Math.atan2(
          Math.cos(incRad) * Math.sin(futurePhase),
          Math.cos(futurePhase)
        ) * (180 / Math.PI);
        let futureLon = futureNodeLon + futureLonOffset;

        // Normalize to -180..180
        futureLon = ((futureLon + 540) % 360) - 180;
        points.push([futureLat, futureLon]);
      }
      return points;
    },
    []
  );

  // Read once at mount: the map is created a single time.
  const bareRef = useRef(bare);

  // Initialize Leaflet map
  useEffect(() => {
    if (!mapRef.current) return;
    if (mapInstanceRef.current) return;

    let cancelled = false;

    import("leaflet").then((L) => {
      if (cancelled || !mapRef.current || mapInstanceRef.current) return;
      // @ts-expect-error Leaflet attaches _leaflet_id
      if (mapRef.current._leaflet_id) return;

      const isBare = bareRef.current;
      const fitZoom = worldFitZoom(mapRef.current.clientWidth);
      // The imagery repeats sideways, so everything drawn on it is drawn on
      // the copies of the world around the view, and follows the view from
      // one copy to the next (see map-wrap). The zoom is limited so those
      // copies are always enough; the frameless map's own limit is stricter.
      const widthMinZoom = minZoomForWidth(mapRef.current.clientWidth);
      const map = L.map(mapRef.current, {
        center: isBare ? [0, 0] : [20, 0],
        zoom: isBare ? fitZoom : Math.max(1, widthMinZoom),
        minZoom: isBare ? fitZoom : widthMinZoom,
        // Fractional zoom lets the world fit the card's width exactly.
        zoomSnap: isBare ? 0 : 1,
        zoomControl: true,
        attributionControl: false,
        // In the scrolling layout the wheel must scroll the page, not zoom the map.
        scrollWheelZoom: !isBare,
        worldCopyJump: true,
      });

      if (isBare) {
        // Keep one world across the width when the card is resized, unless the
        // visitor has zoomed in.
        let fitted = fitZoom;
        map.on("resize", () => {
          const next = worldFitZoom(map.getSize().x);
          const atFit = map.getZoom() <= fitted + 0.01;
          map.setMinZoom(next);
          if (atFit || map.getZoom() < next) map.setView([0, 0], next, { animate: false });
          fitted = next;
        });
      } else {
        map.on("resize", () => map.setMinZoom(minZoomForWidth(map.getSize().x)));
      }
      const wrap = new WorldFollower(map);

      // Satellite imagery basemap
      L.tileLayer(
        "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
        { maxZoom: 18, attribution: "Tiles © Esri" }
      ).addTo(map);

      // Place names + borders overlay. Esri's reference layer is made to sit
      // on their imagery and needs no API key (CARTO's label tiles started
      // returning "API KEY REQUIRED" watermarks in Dec 2026).
      L.tileLayer(
        "https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}",
        { maxZoom: 18, opacity: 0.8 }
      ).addTo(map);

      // Stacked twilight overlays — create a polygon per band for a gradient
      // from ground sunset (light dusk) to astronomical night (full dark).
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

      // Sun marker. The icon has no size of its own: what is drawn is centred
      // on the point and sized in map units, so it can scale.
      const sunIcon = L.divIcon({
        className: "",
        html: `<div style="
          position:absolute;left:0;top:0;transform:translate(-50%,-50%);
          font-size:calc(16 * ${MARK});line-height:1;
          text-shadow:0 0 calc(6 * ${MARK}) rgba(255,220,0,0.9);
        ">☀️</div>`,
        iconSize: [0, 0],
        iconAnchor: [0, 0],
      });
      // One sun on each copy of the world.
      const sunMarkers = WORLD_OFFSETS.map((offset) =>
        L.marker([0, offset], { icon: sunIcon, interactive: false }).addTo(map)
      );

      const drawTerminator = (date: Date) => {
        if (!mapInstanceRef.current) return;
        const ss = getSubSolarPoint(date);
        TWILIGHT_BANDS.forEach((band, i) => {
          const polygon = twilightPolygons[i];
          wrap.place(polygon, buildNightPolygonAtElevation(ss, band.elevDeg), (pts) => polygon.setLatLngs(pts));
        });
        wrap.place(sunMarkers, copiesOfPoint(ss.lat, ss.lon), (at) =>
          sunMarkers.forEach((marker, i) => marker.setLatLng(at[i]))
        );
        terminatorDrawnForRef.current = date.getTime();
      };
      drawTerminatorRef.current = drawTerminator;

      // Update terminator every 60 seconds. (During replay the position
      // updates below also redraw it, as the replay clock can run fast.)
      const terminatorInterval = setInterval(() => {
        drawTerminatorRef.current?.(getCurrentTime());
      }, 60_000);
      terminatorIntervalRef.current = terminatorInterval;

      // Past ground track polyline (solid yellow). The class names let a
      // page's stylesheet scale the line widths (the wall display does).
      const pastPolyline = L.polyline([], {
        color: "#ffd600",
        weight: 3,
        opacity: 0.9,
        className: "gt-past",
      }).addTo(map);

      // Future predicted track (dashed yellow)
      const futurePolyline = L.polyline([], {
        color: "#ffd600",
        weight: 2,
        opacity: 0.5,
        dashArray: "8 6",
        className: "gt-ahead",
      }).addTo(map);

      // ISS marker (18 map units across, with glow), centred on the point.
      const issIcon = L.divIcon({
        className: "",
        html: `<div style="
          position:absolute;left:0;top:0;transform:translate(-50%,-50%);
          box-sizing:border-box;
          width:calc(18 * ${MARK});height:calc(18 * ${MARK});border-radius:50%;
          background:var(--color-accent-red,#ff3d3d);
          box-shadow:0 0 calc(12 * ${MARK}) calc(5 * ${MARK}) rgba(255,61,61,0.7);
          border:calc(2 * ${MARK}) solid #fff;
        "></div>`,
        iconSize: [0, 0],
        iconAnchor: [0, 0],
      });

      // One station marker on each copy of the world.
      const markers = WORLD_OFFSETS.map((offset) => L.marker([0, offset], { icon: issIcon }).addTo(map));

      mapInstanceRef.current = map;
      wrapRef.current = wrap;
      drawTerminator(getCurrentTime());
      markerRef.current = markers;
      pastPolylineRef.current = pastPolyline;
      futurePolylineRef.current = futurePolyline;
      sunMarkerRef.current = sunMarkers;
      initialCenteredRef.current = false;
      pathHistoryRef.current = [];
    });

    return () => {
      cancelled = true;
    };
  }, [getCurrentTime]);

  // Cleanup on unmount or mode switch
  useEffect(() => {
    return () => {
      if (terminatorIntervalRef.current) {
        clearInterval(terminatorIntervalRef.current);
        terminatorIntervalRef.current = null;
      }
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
        wrapRef.current = null;
        markerRef.current = null;
        pastPolylineRef.current = null;
        futurePolylineRef.current = null;
        twilightPolygonRefs.current = [];
        sunMarkerRef.current = null;
        drawTerminatorRef.current = null;
      }
    };
  }, []);

  // Back to the fitted view once the page has been left alone.
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!resting || !bareRef.current || !map) return;
    const fit = map.getMinZoom();
    const centre = map.getCenter();
    const home = Math.abs(centre.lat) < 1e-6 && Math.abs(centre.lng) < 1e-6 && Math.abs(map.getZoom() - fit) < 0.01;
    if (!home) map.setView([0, 0], fit, { animate: false });
  }, [resting]);

  // Update marker, past track, and future track on each orbital update
  useEffect(() => {
    if (!orbital || !markerRef.current || !mapInstanceRef.current || !wrapRef.current) return;
    const wrap = wrapRef.current;

    const latlng: [number, number] = [orbital.lat, orbital.lon];
    const markers = markerRef.current;
    wrap.place(markers, copiesOfPoint(orbital.lat, orbital.lon), (at) =>
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      markers.forEach((m: any, i: number) => m.setLatLng(at[i]))
    );

    // Center map only on first fix
    if (!initialCenteredRef.current) {
      // The frameless map is already fitted to its width.
      if (!bareRef.current) {
        mapInstanceRef.current.setView([20, 0], Math.max(1, mapInstanceRef.current.getMinZoom()));
      }
      initialCenteredRef.current = true;
    }

    // Keep the shading in step with the dashboard clock: a replay jump or a
    // fast replay moves it by more than the once-a-minute redraw allows for.
    const clockMs = getCurrentTime().getTime();
    if (Math.abs(clockMs - terminatorDrawnForRef.current) >= 60_000) {
      drawTerminatorRef.current?.(new Date(clockMs));
    }

    // Accumulate past path: the page's trail when it keeps one, else this map's own.
    const path = trailRef?.current ?? pathHistoryRef.current;
    appendTrailPoint(path, latlng);

    // Each track is drawn as unbroken lines across the view, on whichever
    // copies of the world it shows, so it carries on across the date line
    // instead of stopping there.
    const past = pastPolylineRef.current;
    if (past) wrap.placePath(past, path, (lines) => past.setLatLngs(lines));

    // Update future polyline
    const ahead = futurePolylineRef.current;
    if (ahead) {
      const future = computeFutureTrack(orbital.lat, orbital.lon);
      wrap.placePath(ahead, future, (lines) => ahead.setLatLngs(lines));
    }
  }, [orbital, computeFutureTrack, getCurrentTime, trailRef]);

  const headerRight = (
    <Link
      href="/track"
      style={{
        padding: "1px 7px",
        borderRadius: 3,
        border: "1px solid rgba(0,229,255,0.3)",
        background: "rgba(0,229,255,0.08)",
        color: "var(--color-accent-cyan)",
        fontSize: 9,
        fontFamily: "inherit",
        textDecoration: "none",
        fontWeight: 600,
        letterSpacing: "0.05em",
      }}
    >
      TRACK ↗
    </Link>
  );

  if (bare) {
    return (
      <div
        ref={mapRef}
        style={{ width: "100%", aspectRatio: "var(--map-ratio, 2.1)", maxHeight: "72vh", borderRadius: 8 }}
      />
    );
  }

  return (
    <PanelFrame
      title={t("panels.groundTrack").toUpperCase()}
      icon="🗺️"
      accentColor="var(--color-accent-cyan)"
      headerRight={headerRight}
      bodyClassName=""
    >
      <div
        ref={mapRef}
        style={{ height: 240, width: "100%", borderRadius: 4 }}
      />
    </PanelFrame>
  );
}
