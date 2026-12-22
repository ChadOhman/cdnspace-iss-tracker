/**
 * The replay (SIM) clock, worked out on demand instead of being advanced on
 * every animation frame.
 *
 * The clock is an anchor: "replay time was `simMs` when the monotonic clock
 * read `atMs`, and it runs at `speed` times real time". Reading the time is
 * then arithmetic, so nothing has to tick, and nothing has to re-render, for
 * the replay time to move forward.
 *
 * `nowMs` is a monotonic reading (performance.now() in the browser). Every
 * function is pure and returns a new clock.
 */

export interface ReplayClock {
  mode: "LIVE" | "SIM";
  /** Replay time (ms since the Unix epoch) at the anchor. */
  simMs: number;
  /** Monotonic time at the anchor. */
  atMs: number;
  /** Replay seconds per real second. 0 is paused. */
  speed: number;
}

/** A clock in LIVE mode. Its replay time starts at the wall clock and stays put until SIM is entered. */
export function createReplayClock(wallMs: number, nowMs: number): ReplayClock {
  return { mode: "LIVE", simMs: wallMs, atMs: nowMs, speed: 1 };
}

/** The replay time now. The replay clock only runs in SIM mode: while LIVE it holds its last value. */
export function replayTimeMs(clock: ReplayClock, nowMs: number): number {
  if (clock.mode === "LIVE") return clock.simMs;
  return clock.simMs + (nowMs - clock.atMs) * clock.speed;
}

/** Move the anchor to now, keeping the replay time continuous. */
function settled(clock: ReplayClock, nowMs: number): ReplayClock {
  return { ...clock, simMs: replayTimeMs(clock, nowMs), atMs: nowMs };
}

/** Switch mode. Leaving SIM freezes the replay time; entering it resumes from there. */
export function withMode(clock: ReplayClock, mode: "LIVE" | "SIM", nowMs: number): ReplayClock {
  return { ...settled(clock, nowMs), mode };
}

/** Change the playback speed without the replay time jumping. */
export function withSpeed(clock: ReplayClock, speed: number, nowMs: number): ReplayClock {
  return { ...settled(clock, nowMs), speed };
}

/** Jump to a moment in the past: SIM mode, paused at that time. */
export function jumpedTo(simMs: number, nowMs: number): ReplayClock {
  return { mode: "SIM", simMs, atMs: nowMs, speed: 0 };
}
