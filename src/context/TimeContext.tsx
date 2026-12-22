"use client";

import {
  createContext,
  useContext,
  useState,
  useRef,
  useCallback,
  useEffect,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { DEFAULT_CLOCK, readStoredClock, storeClock, subscribeClock, type ClockFormat } from "@/lib/clock-store";
import { browserZone, forgetZone, rememberZone, zoneLabel } from "@/lib/time-zone";
import type { PlaybackSpeed } from "@/lib/types";
import { createReplayClock, replayTimeMs, withMode, withSpeed, jumpedTo, type ReplayClock } from "@/lib/replay-clock";

type TimeMode = "LIVE" | "SIM";
export type { ClockFormat };

interface TimeContextValue {
  mode: TimeMode;
  setMode: (mode: TimeMode) => void;
  /**
   * The dashboard's current time: the wall clock when LIVE, the replay time in
   * SIM. Read it when you need it (in a timer or an event handler). It is not
   * state, so reading it never causes a render: nothing in this context changes
   * from one animation frame to the next.
   */
  getCurrentTime: () => Date;
  playbackSpeed: PlaybackSpeed;
  setPlaybackSpeed: (speed: PlaybackSpeed) => void;
  jumpTo: (time: Date) => void;
  clockFormat: ClockFormat;
  /** The reader's own choice. Saved in this browser for their next visit. */
  setClockFormat: (fmt: ClockFormat) => void;
  /**
   * A clock for this page only, such as one given in its address. Not saved.
   * `null` goes back to the reader's own choice.
   */
  setPageClockFormat: (fmt: ClockFormat | null) => void;
  /** Format a Date to a time string based on current clockFormat */
  formatTime: (date: Date) => string;
  /** Format a Date to a date+time string based on current clockFormat */
  formatDateTime: (date: Date) => string;
  /** Label for the current clock format ("UTC" or timezone abbreviation) */
  clockLabel: string;
}

const TimeContext = createContext<TimeContextValue | null>(null);

const pad2 = (n: number) => String(n).padStart(2, "0");
const subscribeNever = () => () => {};

export function TimeProvider({
  children,
  initialClock = DEFAULT_CLOCK,
  initialZone = null,
}: {
  children: ReactNode;
  /** The clock the server rendered with, from the reader's cookie. */
  initialClock?: ClockFormat;
  /** The reader's time zone name from their cookie, for the label beside a local clock. */
  initialZone?: string | null;
}) {
  const [mode, setModeState] = useState<TimeMode>("LIVE");
  const [playbackSpeed, setPlaybackSpeedState] = useState<PlaybackSpeed>(1);
  // The saved choice. The first render, on the server and while the page
  // starts, uses what the server read from the cookie, so the two match.
  const savedClock = useSyncExternalStore(subscribeClock, readStoredClock, () => initialClock);
  // Only the browser knows the reader's zone. The server labels a local clock
  // from the zone cookie, and the page corrects the label if the zone differs.
  const zone = useSyncExternalStore(subscribeNever, browserZone, () => initialZone);
  // The zone cookie exists only while the reader's own choice is local time.
  useEffect(() => {
    if (savedClock === "local") rememberZone();
    else forgetZone();
  }, [savedClock]);
  const [pageClockFormat, setPageClockFormat] = useState<ClockFormat | null>(null);
  const clockFormat = pageClockFormat ?? savedClock;
  const setClockFormat = useCallback((fmt: ClockFormat) => {
    setPageClockFormat(null);
    storeClock(fmt);
  }, []);

  // The replay clock lives in a ref and is worked out on demand from an anchor
  // (see replay-clock.ts). The previous version stored the time in state and
  // updated it on every animation frame, which re-rendered every consumer of
  // this context, the whole dashboard included, about 60 times a second.
  const clockRef = useRef<ReplayClock | null>(null);
  const clock = useCallback((): ReplayClock => {
    if (clockRef.current === null) clockRef.current = createReplayClock(Date.now(), performance.now());
    return clockRef.current;
  }, []);

  const getCurrentTime = useCallback((): Date => {
    const c = clock();
    return c.mode === "LIVE" ? new Date() : new Date(replayTimeMs(c, performance.now()));
  }, [clock]);

  const setMode = useCallback(
    (newMode: TimeMode) => {
      clockRef.current = withMode(clock(), newMode, performance.now());
      setModeState(newMode);
    },
    [clock]
  );

  const setPlaybackSpeed = useCallback(
    (speed: PlaybackSpeed) => {
      clockRef.current = withSpeed(clock(), speed, performance.now());
      setPlaybackSpeedState(speed);
    },
    [clock]
  );

  const jumpTo = useCallback((time: Date) => {
    clockRef.current = jumpedTo(time.getTime(), performance.now());
    setModeState("SIM");
    setPlaybackSpeedState(0);
  }, []);

  const formatTime = useCallback(
    (date: Date): string => {
      if (clockFormat === "utc") {
        return `${pad2(date.getUTCHours())}:${pad2(date.getUTCMinutes())}:${pad2(date.getUTCSeconds())}`;
      }
      return `${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`;
    },
    [clockFormat]
  );

  const formatDateTime = useCallback(
    (date: Date): string => {
      if (clockFormat === "utc") {
        return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())} ${formatTime(date)}`;
      }
      return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${formatTime(date)}`;
    },
    [clockFormat, formatTime]
  );

  const clockLabel = clockFormat === "utc" ? "UTC" : zoneLabel(zone);

  // Memoised so consumers re-render only when one of these values changes.
  const value = useMemo<TimeContextValue>(
    () => ({
      mode,
      setMode,
      getCurrentTime,
      playbackSpeed,
      setPlaybackSpeed,
      jumpTo,
      clockFormat,
      setClockFormat,
      setPageClockFormat,
      formatTime,
      formatDateTime,
      clockLabel,
    }),
    [mode, setMode, getCurrentTime, playbackSpeed, setPlaybackSpeed, jumpTo, clockFormat, setClockFormat, formatTime, formatDateTime, clockLabel]
  );

  return <TimeContext.Provider value={value}>{children}</TimeContext.Provider>;
}

export function useTime(): TimeContextValue {
  const ctx = useContext(TimeContext);
  if (!ctx) {
    throw new Error("useTime must be used within a TimeProvider");
  }
  return ctx;
}
