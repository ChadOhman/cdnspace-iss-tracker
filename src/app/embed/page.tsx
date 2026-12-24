"use client";

import { useEffect, useRef } from "react";
import { useTelemetryStream } from "@/hooks/useTelemetryStream";
import { appendTrailPoint, MAX_TRAIL_POINTS, type TrailPoint } from "@/lib/ground-trail";
import { WORLD_OFFSETS, WorldFollower, copiesOfPoint, minZoomForWidth } from "@/lib/map-wrap";

// Leaflet touches `window` at import time, so it is loaded inside the effect
// (same pattern as GroundTrackPanel) and only its types are imported here.
import type * as Leaflet from "leaflet";

/** About two orbits at one position a second. */
const EMBED_TRAIL_POINTS = 2 * MAX_TRAIL_POINTS;

const ISS_ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#00e5ff" stroke-width="2"><circle cx="12" cy="12" r="3"/><line x1="3" y1="12" x2="9" y2="12"/><line x1="15" y1="12" x2="21" y2="12"/><line x1="12" y1="3" x2="12" y2="9"/><line x1="12" y1="15" x2="12" y2="21"/></svg>`;

export default function EmbedPage() {
  const stream = useTelemetryStream(true);
  const mapRef = useRef<HTMLDivElement>(null);
  const leafletMap = useRef<Leaflet.Map | null>(null);
  const markerRef = useRef<Leaflet.Marker[] | null>(null);
  const trailRef = useRef<Leaflet.Polyline | null>(null);
  const trailPoints = useRef<TrailPoint[]>([]);
  // Keeps the marker and the trail on the copies of the world around the view.
  const wrapRef = useRef<WorldFollower | null>(null);

  // Initialize map
  useEffect(() => {
    if (!mapRef.current || leafletMap.current) return;

    let cancelled = false;

    // The page used to rely on a global `L` that nothing ever loaded, so the
    // widget rendered without a map.
    import("leaflet").then((L) => {
      if (cancelled || !mapRef.current || leafletMap.current) return;

      // The map repeats sideways, so the marker and the trail are drawn on
      // the copies of the world around the view, and follow the view from
      // one copy to the next (see map-wrap). The zoom is limited so those
      // copies are always enough.
      const minZoom = Math.max(1, minZoomForWidth(mapRef.current.clientWidth));
      const map = L.map(mapRef.current, {
        center: [0, 0],
        zoom: Math.max(2, minZoom),
        zoomControl: false,
        attributionControl: false,
        minZoom,
        maxZoom: 6,
        worldCopyJump: true,
      });
      map.on("resize", () => map.setMinZoom(Math.max(1, minZoomForWidth(map.getSize().x))));
      wrapRef.current = new WorldFollower(map);

      // Esri dark-gray canvas: keyless (CARTO's basemap tiles started returning
      // "API KEY REQUIRED" watermarks in Dec 2026). Native tiles stop at z16.
      L.tileLayer(
        "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}",
        { maxZoom: 16 }
      ).addTo(map);

      const icon = L.divIcon({
        html: ISS_ICON_SVG,
        className: "",
        iconSize: [24, 24],
        iconAnchor: [12, 12],
      });

      markerRef.current = WORLD_OFFSETS.map((offset) => L.marker([0, offset], { icon }).addTo(map));

      trailRef.current = L.polyline([], {
        color: "#00e5ff",
        weight: 1.5,
        opacity: 0.5,
      }).addTo(map);

      leafletMap.current = map;
    });

    return () => {
      cancelled = true;
      leafletMap.current?.remove();
      leafletMap.current = null;
      markerRef.current = null;
      wrapRef.current = null;
      trailRef.current = null;
    };
  }, []);

  // Update marker position
  useEffect(() => {
    const orbital = stream.orbital;
    if (!orbital || !markerRef.current || !trailRef.current) return;

    const pos: TrailPoint = [orbital.lat, orbital.lon];
    const wrap = wrapRef.current;
    if (!wrap) return;
    const markers = markerRef.current;
    wrap.place(markers, copiesOfPoint(orbital.lat, orbital.lon), (at) =>
      markers.forEach((marker, i) => marker.setLatLng(at[i]))
    );

    // The trail holds about two orbits and carries on across the date line.
    // It used to be thrown away each time the station crossed it. It starts
    // again only when the position jumps, as after a long gap.
    appendTrailPoint(trailPoints.current, pos, EMBED_TRAIL_POINTS);
    const trail = trailRef.current;
    wrap.placePath(trail, trailPoints.current, (lines) => trail.setLatLngs(lines));
  }, [stream.orbital]);

  const orbital = stream.orbital;

  return (
    <div
      style={{
        width: "100%",
        height: "100vh",
        background: "#0a0e14",
        position: "relative",
        overflow: "hidden",
      }}
    >
      <div ref={mapRef} style={{ width: "100%", height: "100%" }} />

      {/* Overlay with stats */}
      {orbital && (
        <div
          style={{
            position: "absolute",
            bottom: 8,
            left: 8,
            zIndex: 1000, // above Leaflet's panes (which go up to 700)
            display: "flex",
            gap: 8,
            padding: "6px 10px",
            background: "rgba(10,14,20,0.85)",
            backdropFilter: "blur(8px)",
            borderRadius: 6,
            border: "1px solid rgba(0,229,255,0.12)",
            fontSize: 10,
            fontFamily: "monospace",
            color: "#94adc4",
          }}
        >
          <span>
            <span style={{ color: "#00e5ff" }}>ALT</span>{" "}
            {Math.round(orbital.altitude)} km
          </span>
          <span>
            <span style={{ color: "#00e5ff" }}>SPD</span>{" "}
            {Math.round(orbital.speedKmH).toLocaleString()} km/h
          </span>
          <span>
            {orbital.isInSunlight ? "☀️" : "🌙"}{" "}
            {orbital.lat >= 0 ? "+" : ""}
            {orbital.lat.toFixed(1)}°,{" "}
            {orbital.lon >= 0 ? "+" : ""}
            {orbital.lon.toFixed(1)}°
          </span>
        </div>
      )}

      {/* Branding */}
      <a
        href="https://iss.cdnspace.ca"
        target="_blank"
        rel="noopener noreferrer"
        style={{
          position: "absolute",
          top: 8,
          right: 8,
          zIndex: 1000,
          padding: "4px 8px",
          background: "rgba(10,14,20,0.85)",
          borderRadius: 4,
          border: "1px solid rgba(0,229,255,0.12)",
          fontSize: 9,
          fontFamily: "monospace",
          color: "#00e5ff",
          textDecoration: "none",
        }}
      >
        🛰️ iss.cdnspace.ca
      </a>
    </div>
  );
}
