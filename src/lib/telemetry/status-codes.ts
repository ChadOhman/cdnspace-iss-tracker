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

// ─── Rotary joints, cabin air units, Canadarm2, Russian segment, computers ───

const JOINT_MODE: Record<string, DecodedState> = {
  "1": { label: "Standby", tone: "none" },
  "4": { label: "Directed position", tone: "info" },
  "5": { label: "Autotrack", tone: "ok" },
  "6": { label: "Blind", tone: "info" },
  "7": { label: "Shutdown", tone: "warn" },
  "8": { label: "Switchover", tone: "info" },
};

/** Software mode of a solar (SARJ) or radiator (TRRJ) rotary joint. */
export function decodeJointMode(raw: string): DecodedState {
  return decodeFrom(JOINT_MODE, raw ?? "");
}

const CCAA: Record<string, DecodedState> = {
  "0": { label: "Reset", tone: "info" },
  "1": { label: "Drain", tone: "info" },
  "2": { label: "Dryout", tone: "info" },
  "3": { label: "EIB off", tone: "none" },
  "4": { label: "Off", tone: "none" },
  "5": { label: "On", tone: "ok" },
  "6": { label: "Startup", tone: "info" },
  "7": { label: "Test", tone: "info" },
};

/** Cabin air conditioner (Common Cabin Air Assembly) state. */
export function decodeCcaa(raw: string): DecodedState {
  return decodeFrom(CCAA, raw ?? "");
}

const ARM_BASE: Record<string, string> = {
  "1": "Destiny",
  "2": "Tranquility",
  "4": "Harmony",
  "7": "Mobile base, fixture 1",
  "8": "Mobile base, fixture 2",
  "11": "Mobile base, fixture 3",
  "13": "Mobile base, fixture 4",
  "14": "Zarya",
  "16": "Payload attachment (POA)",
  "19": "Arm tip",
  "63": "Undefined",
};

/** Where Canadarm2 is anchored (CSASSRMS002). */
export function decodeArmBase(raw: string): string {
  const key = (raw ?? "").trim();
  if (!key) return "—";
  return ARM_BASE[key] ?? `Code ${key}`;
}

const ARM_END: Record<string, string> = { "0": "End A", "5": "End B" };

/** Which of the arm's two ends is the anchored one (CSASSRMS003). */
export function decodeArmEnd(raw: string): string {
  const key = (raw ?? "").trim();
  if (!key) return "—";
  return ARM_END[key] ?? `Code ${key}`;
}

const ARM_TIP: Record<string, DecodedState> = {
  "0": { label: "Released", tone: "none" },
  "1": { label: "Captive", tone: "info" },
  "2": { label: "Captured", tone: "ok" },
};

/** What the arm's free end is holding (CSASSRMS011). */
export function decodeArmTip(raw: string): DecodedState {
  return decodeFrom(ARM_TIP, raw ?? "");
}

const GNC_ROUTINE = new Set([
  "CMG Attitude Control", "Attitude Hold", "Standard", "LVLH", "GPS 1", "GPS 2", "Momentum Mgmt",
]);
const GNC_NOTABLE = new Set([
  "Free Drift", "CMG Thruster Assist", "Reboost", "Proximity Ops", "External Ops", "Survival", "ASCR",
]);

/** A guidance value already turned into words by the telemetry client. */
export function judgeGnc(value: string): DecodedState {
  const label = (value ?? "").trim();
  if (!label) return { label: "—", tone: "none" };
  if (GNC_ROUTINE.has(label)) return { label, tone: "ok" };
  if (GNC_NOTABLE.has(label)) return { label, tone: "info" };
  return { label, tone: "none" };
}

const RS_STATION_MODE: Record<string, DecodedState> = {
  "1": { label: "Crew rescue", tone: "bad" },
  "2": { label: "Survival", tone: "bad" },
  "3": { label: "Reboost", tone: "info" },
  "4": { label: "Proximity operations", tone: "info" },
  "5": { label: "Spacewalk", tone: "info" },
  "6": { label: "Microgravity", tone: "ok" },
  "7": { label: "Standard", tone: "ok" },
};
const RS_ATTITUDE_MODE: Record<string, DecodedState> = {
  "0": { label: "Inertial", tone: "none" },
  "1": { label: "LVLH SM", tone: "none" },
  "2": { label: "Solar orientation", tone: "none" },
  "3": { label: "Current LVLH", tone: "none" },
  "4": { label: "Current inertial", tone: "none" },
  "5": { label: "Damping", tone: "none" },
  "6": { label: "TEA", tone: "none" },
  "7": { label: "X-POP", tone: "none" },
};
const RS_DYNAMIC_MODE: Record<string, DecodedState> = {
  "0": { label: "Reserved", tone: "none" },
  "1": { label: "Thrusters", tone: "info" },
  "2": { label: "Gyros", tone: "ok" },
  "3": { label: "Gyros, US desaturation", tone: "ok" },
  "4": { label: "Gyros, Russian desaturation", tone: "ok" },
  "5": { label: "Translation thrusters", tone: "info" },
  "6": { label: "Thrusters assisting gyros", tone: "info" },
  "7": { label: "Free drift", tone: "info" },
};

/** Russian segment station mode (RUSSEG000001). */
export function decodeRsStationMode(raw: number): DecodedState {
  return decodeFrom(RS_STATION_MODE, raw);
}
/** Russian segment attitude mode (RUSSEG000021). */
export function decodeRsAttitudeMode(raw: number): DecodedState {
  return decodeFrom(RS_ATTITUDE_MODE, raw);
}
/** Russian segment dynamic mode (RUSSEG000025). */
export function decodeRsDynamicMode(raw: number): DecodedState {
  return decodeFrom(RS_DYNAMIC_MODE, raw);
}

/**
 * A station computer (MDM) or a solar power bus controller (PVCU).
 * Computers: 0 normal, 1 flagged, 3 failed. Bus controllers: 1 on, else off.
 */
export function decodeComputer(status: number, pvcu: boolean): DecodedState {
  if (pvcu) return status === 1 ? { label: "On", tone: "ok" } : { label: "Off", tone: "none" };
  if (status === 0) return { label: "OK", tone: "ok" };
  if (status === 1) return { label: "Flagged", tone: "warn" };
  if (status === 3) return { label: "Failed", tone: "bad" };
  return { label: `Code ${status}`, tone: "none" };
}

/**
 * True when a guidance input (navigation, rate or position source) reports
 * that it has no source at all. NASA sends the word "None" for that.
 */
export function isSourceMissing(value: string): boolean {
  return (value ?? "").trim().toLowerCase() === "none";
}
