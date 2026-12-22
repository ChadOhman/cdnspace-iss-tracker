/**
 * The reader's units, metric or imperial, kept in this browser so they are
 * still set on their next visit.
 *
 * The server always renders metric first: it cannot see what is stored here.
 * A returning reader who chose imperial sees metric for a moment before the
 * page switches.
 */

import { createStoredChoice } from "./stored-choice";

export type UnitSystem = "metric" | "imperial";

export const UNIT_SYSTEMS: readonly UnitSystem[] = ["metric", "imperial"];
export const DEFAULT_UNITS: UnitSystem = "metric";
export const UNITS_STORAGE_KEY = "preferences.units";

const choice = createStoredChoice<UnitSystem>({
  key: UNITS_STORAGE_KEY,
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
