"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { ISSEvent, ISSTelemetry, PassPrediction } from "@/lib/types";

function subscribeToHash(onChange: () => void): () => void {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
}

/** The URL hash without its "#", so each view has a link of its own. */
export function useHash(): string {
  return useSyncExternalStore(
    subscribeToHash,
    () => window.location.hash.slice(1),
    () => ""
  );
}

/**
 * Sample telemetry for working on the systems views while NASA's feed is down.
 * Development only: add `?sample=quiet`, `?sample=spacewalk` or `?sample=arrival` to the address.
 * In a production build this is always null and the sample data is not bundled.
 */
export function useSampleTelemetry(): ISSTelemetry | null {
  const [sample, setSample] = useState<ISSTelemetry | null>(null);
  useEffect(() => {
    if (process.env.NODE_ENV === "development") {
      const scenario = new URLSearchParams(window.location.search).get("sample");
      if (scenario !== "quiet" && scenario !== "spacewalk" && scenario !== "arrival") return;
      let cancelled = false;
      Promise.all([import("./sample-telemetry"), import("@/lib/telemetry/lightstreamer-client")]).then(
        ([fixture, client]) => {
          if (!cancelled) setSample(client.deriveTelemetry(fixture.sampleChannels(scenario)));
        }
      );
      return () => {
        cancelled = true;
      };
    }
  }, []);
  return sample;
}

export type PassStatus = "idle" | "locating" | "denied" | "error" | "ready";

/**
 * Upcoming visible passes for the visitor's location. Asks for the location
 * only when `locate` is called, unless the visitor has already allowed it for
 * this site. The location is used for the request and is not stored.
 *
 * `fixed` gives the location outright (a wall display is told where it is in
 * its address) and no location is asked for. `refreshMs` asks again that
 * often: predictions only reach two days ahead, and a screen can stay up for
 * weeks. A refresh that fails keeps the passes already shown.
 */
export function useNextPasses(
  options: { fixed?: { lat: number; lon: number } | null; refreshMs?: number } = {}
): { status: PassStatus; passes: PassPrediction[]; locate: () => void } {
  const fixedLat = options.fixed?.lat ?? null;
  const fixedLon = options.fixed?.lon ?? null;
  const refreshMs = options.refreshMs ?? 0;
  const [state, setState] = useState<{ status: PassStatus; passes: PassPrediction[] }>({
    status: "idle",
    passes: [],
  });
  // The last location passes were asked for, so a refresh can ask again.
  const coordsRef = useRef<{ lat: string; lon: string } | null>(null);

  const load = useCallback(async (lat: string, lon: string, refresh = false) => {
    coordsRef.current = { lat, lon };
    try {
      const res = await fetch(`/api/passes?lat=${lat}&lon=${lon}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data: unknown = await res.json();
      setState({ status: "ready", passes: Array.isArray(data) ? (data as PassPrediction[]) : [] });
    } catch {
      if (!refresh) setState({ status: "error", passes: [] });
    }
  }, []);

  const locate = useCallback(() => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setState({ status: "denied", passes: [] });
      return;
    }
    setState((prev) => ({ ...prev, status: "locating" }));
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        void load(pos.coords.latitude.toFixed(3), pos.coords.longitude.toFixed(3));
      },
      () => setState({ status: "denied", passes: [] }),
      { maximumAge: 10 * 60 * 1000, timeout: 15_000 }
    );
  }, [load]);

  useEffect(() => {
    if (fixedLat !== null && fixedLon !== null) {
      void load(String(fixedLat), String(fixedLon));
      return;
    }
    let cancelled = false;
    navigator.permissions
      ?.query({ name: "geolocation" })
      .then((permission) => {
        if (!cancelled && permission.state === "granted") locate();
      })
      .catch(() => {
        // Permissions API unavailable: wait for the visitor to ask.
      });
    return () => {
      cancelled = true;
    };
  }, [fixedLat, fixedLon, load, locate]);

  useEffect(() => {
    if (refreshMs <= 0) return;
    const id = setInterval(() => {
      const coords = coordsRef.current;
      if (coords) void load(coords.lat, coords.lon, true);
    }, refreshMs);
    return () => clearInterval(id);
  }, [refreshMs, load]);

  return { ...state, locate };
}

/**
 * Sort the events feed into what is in progress and what is still to come.
 * The feed's `active` list also carries events that are only scheduled, so the
 * status of each event decides, not the list it arrived in.
 */
export function pickStationEvents(data: { active?: ISSEvent[]; upcoming?: ISSEvent[] }): {
  active: ISSEvent | null;
  upcoming: ISSEvent[];
} {
  const seen = new Set<string>();
  const all = [...(data.active ?? []), ...(data.upcoming ?? [])].filter((e) => {
    if (seen.has(e.id)) return false;
    seen.add(e.id);
    return true;
  });
  return {
    active: all.find((e) => e.status === "active") ?? null,
    upcoming: all
      .filter((e) => e.status === "scheduled")
      .sort((a, b) => a.scheduledStart - b.scheduledStart),
  };
}

/** The event in progress (if any) and the next scheduled one, refreshed every 5 minutes. */
export interface StationEvents {
  active: ISSEvent | null;
  upcoming: ISSEvent[];
  loaded: boolean;
  /** True when the last request failed, so "nothing scheduled" can't be claimed. */
  failed: boolean;
}

export function useStationEvents(): StationEvents {
  const [state, setState] = useState<StationEvents>({
    active: null,
    upcoming: [],
    loaded: false,
    failed: false,
  });

  useEffect(() => {
    let cancelled = false;
    function load() {
      fetch("/api/events")
        .then((r) => {
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          return r.json();
        })
        .then((data: { active?: ISSEvent[]; upcoming?: ISSEvent[] }) => {
          if (cancelled) return;
          setState({ ...pickStationEvents(data), loaded: true, failed: false });
        })
        .catch(() => {
          if (!cancelled) setState((prev) => ({ ...prev, loaded: true, failed: true }));
        });
    }
    load();
    const id = setInterval(load, 5 * 60 * 1000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, []);

  return state;
}
