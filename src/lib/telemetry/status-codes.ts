/**
 * NASA's enumerated status codes, decoded once for every view that shows them.
 *
 * Codes are as documented in the node-red-iss-data-streamer README. Some
 * systems count 1, 2, 3…; the urine processor uses bit values (2, 4, 8…).
 */

/** How a state should read at a glance. "none" means no judgement is made. */
export type Tone = "ok" | "info" | "warn" | "bad" | "none";

export interface DecodedState {
  label: string;
  tone: Tone;
}

/** Oxygen Generation System (NODE3000010). */
export const OGS_STATUS: Record<string, string> = {
  "1": "Process",
  "2": "Standby",
  "3": "Shutdown",
  "4": "Stop",
  "5": "Vent Dome",
  "6": "Inert Dome",
  "7": "Fast Shutdown",
  "8": "N₂ Purge Shutdown",
};

/** Urine Processor Assembly (NODE3000004). Bit values. */
export const UPA_STATUS: Record<string, string> = {
  "2": "Stop",
  "4": "Shutdown",
  "8": "Maintenance",
  "16": "Normal",
  "32": "Standby",
  "64": "Idle",
  "128": "System Initialized",
};

/** Water Processor Assembly (NODE3000006). */
export const WPA_STATUS: Record<string, string> = {
  "1": "Stop",
  "2": "Shutdown",
  "3": "Standby",
  "4": "Process",
  "5": "Hot Service",
  "6": "Flush",
  "7": "Warm Shutdown",
};

const RUNNING = new Set(["Process", "Normal"]);
const RESTING = new Set(["Standby", "Idle"]);

/**
 * Decode a processor status. A code the table doesn't know is shown as
 * "Code N" rather than guessed at; an empty value reads as "—".
 */
export function decodeProcessor(table: Record<string, string>, raw: string): DecodedState {
  const trimmed = raw.trim();
  if (!trimmed) return { label: "—", tone: "none" };
  const known = table[trimmed];
  // An unrecognised code is shown as sent, with no judgement attached.
  if (known === undefined) {
    return { label: Number.isNaN(Number(trimmed)) ? trimmed : `Code ${trimmed}`, tone: "none" };
  }
  const label = known;
  if (RUNNING.has(label)) return { label, tone: "ok" };
  if (RESTING.has(label)) return { label, tone: "info" };
  return { label, tone: "warn" };
}

function decodeFrom(table: Record<string, DecodedState>, raw: string | number): DecodedState {
  const key = String(raw).trim();
  if (!key) return { label: "—", tone: "none" };
  return table[key] ?? { label: `Code ${key}`, tone: "none" };
}

const VALVE: Record<string, DecodedState> = {
  "0": { label: "Closed", tone: "none" },
  "1": { label: "Open", tone: "ok" },
  "2": { label: "In transit", tone: "warn" },
  "3": { label: "Failed", tone: "bad" },
};

/** Airlock gas supply valve position (AIRLOCK000050–052). */
export function decodeValve(raw: string): DecodedState {
  return decodeFrom(VALVE, raw);
}

const PUMP: Record<string, DecodedState> = {
  "0": { label: "Off", tone: "none" },
  "1": { label: "On", tone: "ok" },
  "2": { label: "Failed", tone: "bad" },
};

/** Crew lock depressurisation pump (AIRLOCK000047). */
export function decodePump(raw: string): DecodedState {
  return decodeFrom(PUMP, raw);
}

const CHARGER: Record<string, DecodedState> = {
  "0": { label: "Normal", tone: "ok" },
  "1": { label: "No data", tone: "warn" },
  "2": { label: "Missing", tone: "warn" },
  "3": { label: "Extra", tone: "warn" },
};

/** Suit battery charger overall status (AIRLOCK000019–022). */
export function decodeCharger(raw: number): DecodedState {
  return decodeFrom(CHARGER, raw);
}

const CHARGER_SLOT: Record<string, DecodedState> = {
  "0": { label: "Idle", tone: "none" },
  "1": { label: "Charging", tone: "info" },
  "2": { label: "Complete", tone: "ok" },
  "3": { label: "Stop switch", tone: "warn" },
  "4": { label: "Open circuit", tone: "bad" },
  "5": { label: "Wrong battery", tone: "bad" },
  "6": { label: "Over temperature", tone: "bad" },
  "7": { label: "Amp-hours OK", tone: "ok" },
  "8": { label: "Amp-hour error", tone: "bad" },
  "9": { label: "Low slope", tone: "warn" },
  "10": { label: "Power error", tone: "bad" },
  "11": { label: "Reverse polarity", tone: "bad" },
  "12": { label: "Short", tone: "bad" },
  "13": { label: "Timeout", tone: "bad" },
  "14": { label: "External temperature", tone: "bad" },
  "15": { label: "Discharging", tone: "info" },
  "16": { label: "Waiting to discharge", tone: "none" },
  "17": { label: "Waiting to charge", tone: "none" },
};

/** One charging slot of a suit battery charger (AIRLOCK000023–046). */
export function decodeChargerSlot(raw: number): DecodedState {
  return decodeFrom(CHARGER_SLOT, raw);
}
