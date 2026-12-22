"use client";

import { useEffect, useState } from "react";
import { useTime } from "@/context/TimeContext";

/**
 * The dashboard's current time in milliseconds, refreshed on an interval:
 * the wall clock when LIVE, the replay time in SIM. Null until mounted, so
 * server and client render the same thing first.
 *
 * Anything counted "from now" (countdowns, elapsed times, days docked) should
 * count from this, so that it follows the replay clock during replay.
 */
export function useDashboardNow(intervalMs = 1000): number | null {
  const { mode, getCurrentTime } = useTime();
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const read = () => setNow(getCurrentTime().getTime());
    const first = setTimeout(read, 0);
    const id = setInterval(read, intervalMs);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
    // `mode` is here so a switch between live and replay is picked up at once.
  }, [mode, getCurrentTime, intervalMs]);
  return now;
}
