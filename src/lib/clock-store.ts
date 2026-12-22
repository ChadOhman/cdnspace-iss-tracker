/**
 * The reader's clock, UTC or their local time, kept in this browser so it is
 * still set on their next visit.
 *
 * It is mirrored into a cookie so the server can render the page with that
 * clock from the start. The server does not know the reader's time zone, so
 * a reader on local time also has their zone's name kept (see time-zone.ts).
 */

import { createStoredChoice } from "./stored-choice";

export type ClockFormat = "utc" | "local";

export const CLOCK_FORMATS: readonly ClockFormat[] = ["utc", "local"];
export const DEFAULT_CLOCK: ClockFormat = "utc";
export const CLOCK_STORAGE_KEY = "preferences.clock";
export const CLOCK_COOKIE = "pref_clock";

const choice = createStoredChoice<ClockFormat>({
  key: CLOCK_STORAGE_KEY,
  cookie: CLOCK_COOKIE,
  values: CLOCK_FORMATS,
  fallback: DEFAULT_CLOCK,
});

/** The stored text as a clock. Anything that is not one of the choices is the default. */
export const parseClock = choice.parse;
export const readStoredClock = choice.read;
/** Save the reader's choice and tell everything on this page that reads it. */
export const storeClock = choice.store;
/** Call `onChange` when the clock changes, on this page or in another tab. */
export const subscribeClock = choice.subscribe;
