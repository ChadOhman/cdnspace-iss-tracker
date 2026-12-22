"use client";

import { useState, useEffect } from "react";
import { useTime } from "@/context/TimeContext";
import type { Snapshot } from "@/lib/types";

const POLL_MS = 1000;

export interface SimTelemetry {
  /** The archived snapshot for the replay time, or null when LIVE or when there is none. */
  snapshot: Snapshot | null;
  /**
   * True in SIM mode when the last request for the replay time got no snapshot
   * (nothing archived for that time, or the request failed). The dashboard is
   * then not showing archived data and must say so.
   */
  unavailable: boolean;
}

const IDLE: SimTelemetry = { snapshot: null, unavailable: false };
const UNAVAILABLE: SimTelemetry = { snapshot: null, unavailable: true };

/**
 * The archived snapshot for the replay time.
 *
 * While in SIM mode this checks the replay clock once a second and fetches a
 * snapshot whenever the replay time has moved to a different second. It reads
 * the clock on a timer instead of subscribing to it, so the dashboard that
 * calls this hook is not re-rendered as the clock advances.
 */
export function useSimTelemetry(): SimTelemetry {
  const { mode, getCurrentTime } = useTime();
  const [state, setState] = useState<SimTelemetry>(IDLE);

  useEffect(() => {
    if (mode !== "SIM") {
      setState(IDLE);
      return;
    }

    let cancelled = false;
    let lastSecond: number | null = null;
    let latestRequest = 0;

    function poll() {
      const time = getCurrentTime();
      const second = Math.floor(time.getTime() / 1000);
      if (second === lastSecond) return;
      lastSecond = second;

      const request = ++latestRequest;
      fetch(`/api/snapshot?timestamp=${encodeURIComponent(time.toISOString())}`)
        .then((res) => (res.ok ? (res.json() as Promise<Snapshot>) : null))
        .catch(() => null)
        .then((data) => {
          // Ignore a slow answer that a newer request has overtaken.
          if (cancelled || request !== latestRequest) return;
          setState(data ? { snapshot: data, unavailable: false } : UNAVAILABLE);
        });
    }

    // Ask straight away, so replay does not sit on live data for a second.
    poll();
    const id = setInterval(poll, POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [mode, getCurrentTime]);

  return state;
}
