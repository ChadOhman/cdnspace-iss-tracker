/**
 * The reader's units, metric or imperial, kept in this browser so they are
 * still set on their next visit.
 *
 * They are mirrored into a cookie so the server can render the page in those
 * units from the start.
 */

import { createStoredChoice } from "./stored-choice";

export type UnitSystem = "metric" | "imperial";

export const UNIT_SYSTEMS: readonly UnitSystem[] = ["metric", "imperial"];
export const DEFAULT_UNITS: UnitSystem = "metric";
export const UNITS_STORAGE_KEY = "preferences.units";
export const UNITS_COOKIE = "pref_units";

const choice = createStoredChoice<UnitSystem>({
  key: UNITS_STORAGE_KEY,
  cookie: UNITS_COOKIE,
  values: UNIT_SYSTEMS,
  fallback: DEFAULT_UNITS,
});

/** The stored text as units. Anything that is not one of the choices is the default. */
export const parseUnits = choice.parse;
export const readStoredUnits = choice.read;
/** Save the reader's choice and tell everything on this page that reads it. */
export const storeUnits = choice.store;
/** Call `onChange` when the units change, on this page or in another tab. */
export const subscribeUnits = choice.subscribe;
