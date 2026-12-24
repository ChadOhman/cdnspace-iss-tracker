/**
 * The series /api/history can return, by the name a caller asks for.
 *
 * Each is a column of the archived orbital state. The query checks a request
 * against this list before the name goes anywhere near SQL, and the API
 * reference page lists the same names, so the two cannot drift apart.
 */
export const HISTORY_METRICS = [
  "altitude",
  "velocity",
  "speed_kmh",
  "latitude",
  "longitude",
  "inclination",
  "beta_angle",
  "iss_mass_kg",
  "momentum_percent",
  "gnc_delta_r_km",
  "gnc_delta_v_ms",
] as const;

export type HistoryMetric = (typeof HISTORY_METRICS)[number];
