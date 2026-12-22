"use client";

import { useState, useEffect } from "react";
import { useTime } from "@/context/TimeContext";
import type { Snapshot } from "@/lib/types";

const POLL_MS = 1000;

/**
 * The archived snapshot for the replay time, or null when LIVE.
 *
 * While in SIM mode this checks the replay clock once a second and fetches a
 * snapshot whenever the replay time has moved to a different second. It reads
 * the clock on a timer instead of subscribing to it, so the dashboard that
 * calls this hook is not re-rendered as the clock advances.
 */
export function useSimTelemetry(): Snapshot | null {
  const { mode, getCurrentTime } = useTime();
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);

  useEffect(() => {
    if (mode !== "SIM") {
      setSnapshot(null);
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
        .then((res) => {
          if (!res.ok) return null;
          return res.json() as Promise<Snapshot>;
        })
        .then((data) => {
          // Ignore a slow answer that a newer request has overtaken.
          if (!cancelled && request === latestRequest) setSnapshot(data);
        })
        .catch(() => {
          // swallow errors: SIM mode is best-effort
        });
    }

    const id = setInterval(poll, POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [mode, getCurrentTime]);

  return snapshot;
}
