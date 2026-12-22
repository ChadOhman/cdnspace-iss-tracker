/**
 * Rules that turn raw station telemetry into the at-a-glance judgements shown
 * in the redesigned Systems view. Kept free of React so they can be tested.
 *
 * A judgement is only made where the tracker already had a rule for it. Where
 * there is none, the value is shown without a colour.
 */

import type { ISSTelemetry } from "@/lib/types";
import {
  decodeArmBase,
  decodeArmTip,
  decodeChargerSlot,
  decodeProcessor,
  decodePump,
  OGS_STATUS,
  UPA_STATUS,
  WPA_STATUS,
  type Tone,
} from "@/lib/telemetry/status-codes";

/**
 * Typical operating ranges, shown as shaded bands for context. They are not
 * NASA alarm limits.
 */
export const TYPICAL_RANGE = {
  /** Oxygen partial pressure, mmHg */
  o2: [146, 178] as const,
  /** Carbon dioxide partial pressure, mmHg (the tracker's long-standing "green" threshold) */
  co2: [0, 4] as const,
  /** Total cabin pressure, mmHg */
  total: [734, 770] as const,
};

/** Axis limits for the cabin air meters, mmHg. */
export const AIR_SCALE = {
  o2: [100, 220] as const,
  co2: [0, 10] as const,
  n2: [450, 650] as const,
  total: [650, 800] as const,
};

/**
 * Full-scale values for the bars drawn beside a reading. They are drawing
 * scales carried over from the classic dashboard, chosen so that a change is
 * easy to see. They are not tank capacities or NASA limits.
 */
export const BAR_SCALE = {
  /** High-pressure oxygen tank, psi */
  o2HighPsi: [0, 14000],
  /** Low-pressure oxygen tank, psi */
  o2LowPsi: [0, 5000],
  /** Nitrogen tank, psi */
  n2Psi: [0, 10000],
  /** Airlock chamber, mmHg. Sea-level pressure is about 760. */
  chamberMmhg: [0, 800],
  /** One solar array power channel, volts */
  arrayVolts: [0, 160],
} as const satisfies Record<string, readonly [number, number]>;

/** The label of each Russian docking port. Its explanation is the same key with "Hint" added. */
export const RS_PORT_LABEL: Record<string, string> = {
  smForward: "sys.portSmForward",
  smAft: "sys.portSmAft",
  smNadir: "sys.portSmNadir",
  fgbNadir: "sys.portFgbNadir",
  smNadirUdm: "sys.portUdm",
  mrm1: "sys.portMrm1",
  mrm2: "sys.portMrm2",
};

/** Position of `value` along [min, max] as 0–100, clamped. */
export function scalePercent(value: number, [min, max]: readonly [number, number]): number {
  if (!Number.isFinite(value) || max <= min) return 0;
  return Math.max(0, Math.min(100, ((value - min) / (max - min)) * 100));
}

/** CO₂ partial pressure: under 4 mmHg is fine, under 7 is elevated, above is high. */
export function co2Tone(mmhg: number): Tone {
  if (mmhg < 4) return "ok";
  if (mmhg < 7) return "warn";
  return "bad";
}

export type ChamberState = "pressurized" | "partial" | "vacuum";

/** Airlock chamber state from its pressure. Cabin pressure is about 760 mmHg. */
export function chamberState(mmhg: number): ChamberState {
  if (mmhg > 700) return "pressurized";
  if (mmhg > 300) return "partial";
  return "vacuum";
}

/** A suit draws no oxygen and no current from the umbilical when it is not in use. */
export function isSuitOnStandby(o2PressurePsi: number, o2CurrentA: number): boolean {
  return Math.abs(o2PressurePsi) < 0.5 && Math.abs(o2CurrentA) < 0.1;
}

export interface ComputerHealth {
  /** Computers reporting normally */
  ok: number;
  /** Reporting, but flagged */
  flagged: number;
  failed: number;
  total: number;
}

/** Health of the station's control computers (MDMs). Solar bus switches are not computers and are left out. */
export function computerHealth(telemetry: ISSTelemetry): ComputerHealth {
  const computers = telemetry.systems.mdms.filter((m) => !m.pvcu);
  return {
    ok: computers.filter((m) => m.status === 0).length,
    flagged: computers.filter((m) => m.status === 1).length,
    failed: computers.filter((m) => m.status === 3).length,
    total: computers.length,
  };
}

export interface ChargerSlots {
  charging: number;
  complete: number;
  faults: number;
}

/** What the six slots of one suit battery charger are doing. */
export function chargerSlots(slots: number[]): ChargerSlots {
  const decoded = slots.map(decodeChargerSlot);
  return {
    charging: decoded.filter((s) => s.label === "Charging").length,
    complete: decoded.filter((s) => s.label === "Complete").length,
    faults: decoded.filter((s) => s.tone === "bad").length,
  };
}

export interface AirlockActivity {
  /** A chamber is below cabin pressure */
  depressurized: boolean;
  pumpOn: boolean;
  /** Suits drawing oxygen or power from the airlock */
  suitsInUse: number;
  chargersOn: boolean;
  /** Nothing above is happening */
  quiet: boolean;
}

/** Whether anything is going on in the airlock, the first sign of a spacewalk being prepared. */
export function airlockActivity(telemetry: ISSTelemetry): AirlockActivity {
  const a = telemetry.airlock;
  const depressurized =
    chamberState(a.crewLockPressureMmhg) !== "pressurized" ||
    chamberState(a.equipLockPressureMmhg) !== "pressurized";
  const pumpOn = a.crewLockPump.trim() === "1";
  const suitsInUse = [
    [a.emu1O2Pressure, a.emu1O2Current],
    [a.emu2O2Pressure, a.emu2O2Current],
    [a.emu3O2Pressure, a.emu3O2Current],
  ].filter(([p, c]) => !isSuitOnStandby(p, c)).length;
  const chargersOn = telemetry.emuBatteries.active;
  return {
    depressurized,
    pumpOn,
    suitsInUse,
    chargersOn,
    quiet: !depressurized && !pumpOn && suitsInUse === 0 && !chargersOn,
  };
}

/** The worst of several tones, for a one-dot summary. "none" never wins over a real judgement. */
export function worstTone(tones: Tone[]): Tone {
  const rank: Tone[] = ["bad", "warn", "info", "ok", "none"];
  for (const tone of rank) if (tones.includes(tone)) return tone;
  return "none";
}

/** Water recovery at a glance: the worst of the three processors. */
export function waterTone(telemetry: ISSTelemetry): Tone {
  const e = telemetry.eclss;
  return worstTone([
    decodeProcessor(UPA_STATUS, e.upaStatus).tone,
    decodeProcessor(WPA_STATUS, e.wpaStatus).tone,
    decodeProcessor(OGS_STATUS, e.ogsStatus).tone,
  ]);
}

// ─── Attitude, thermal, Russian segment, computers ───────────────────────────

/**
 * Gyro momentum as a share of capacity. NASA sends the percentage directly;
 * if that channel is empty it is worked out from the two momentum readings.
 */
export function momentumPercent(telemetry: ISSTelemetry): number {
  const a = telemetry.attitude;
  if (a.momentumPercent > 0) return a.momentumPercent;
  return a.momentumCapacity > 0 ? (a.momentumSaturation / a.momentumCapacity) * 100 : 0;
}

/** The tracker's long-standing thresholds: above 80% red, above 50% amber. */
export function momentumTone(percent: number): Tone {
  if (percent > 80) return "bad";
  if (percent > 50) return "warn";
  return "ok";
}

/** Coolant loop fill: below 30% red, below 60% amber (the tracker's existing rule). */
export function coolantTone(percent: number): Tone {
  if (percent < 30) return "bad";
  if (percent < 60) return "warn";
  return "none";
}

/** Attitude chip: an alarm outranks everything, then gyro momentum. */
export function attitudeTone(telemetry: ISSTelemetry): Tone {
  const a = telemetry.attitude;
  if (a.stationAlarm !== 0 || a.gyroAlarm !== 0) return "bad";
  return momentumTone(momentumPercent(telemetry));
}

/** Numeric value of a raw channel, 0 when it is absent or not a number. */
export function channelNumber(telemetry: ISSTelemetry, id: string): number {
  const raw = telemetry.channels[id]?.value;
  return raw ? parseFloat(raw) || 0 : 0;
}

export interface RussianSegment {
  stationMode: number;
  attitudeMode: number;
  dynamicMode: number;
  motionMaster: boolean;
  freeDriftPrep: boolean;
  thrustersTerminated: boolean;
  dockingFlag: boolean;
  hooksClosed: boolean;
  ports: Array<{ key: string; docked: boolean }>;
  kurs: {
    active: boolean;
    failure: boolean;
    rangeM: number;
    rangeRateMs: number;
    set1: boolean;
    set2: boolean;
    capture: boolean;
    targetAcquired: boolean;
    functional: boolean;
    standby: boolean;
    testMode: boolean;
  };
}

/** The Russian segment channels (RUSSEG000001 to 025), read into named fields. */
export function russianSegment(telemetry: ISSTelemetry): RussianSegment {
  const n = (suffix: string) => channelNumber(telemetry, `RUSSEG0000${suffix}`);
  const on = (suffix: string) => n(suffix) === 1;
  const kurs = {
    failure: on("04"),
    rangeM: n("05"),
    rangeRateMs: n("06"),
    set1: on("02"),
    set2: on("03"),
    capture: on("08"),
    targetAcquired: on("09"),
    functional: on("10"),
    standby: on("11"),
    testMode: on("07"),
  };
  return {
    stationMode: n("01"),
    attitudeMode: n("21"),
    dynamicMode: n("25"),
    motionMaster: on("22"),
    freeDriftPrep: on("23"),
    thrustersTerminated: on("24"),
    dockingFlag: on("12"),
    hooksClosed: on("20"),
    ports: [
      { key: "smForward", docked: on("13") },
      { key: "smAft", docked: on("14") },
      { key: "smNadir", docked: on("15") },
      { key: "fgbNadir", docked: on("16") },
      { key: "smNadirUdm", docked: on("17") },
      { key: "mrm1", docked: on("18") },
      { key: "mrm2", docked: on("19") },
    ],
    kurs: {
      ...kurs,
      active:
        kurs.set1 || kurs.set2 || kurs.testMode || kurs.capture || kurs.targetAcquired ||
        kurs.functional || kurs.standby || kurs.rangeM > 0,
    },
  };
}

/** Display order of the computer groups. */
export const COMPUTER_GROUPS = [
  "cnc", "gnc", "icz", "pmcu", "lab", "node", "airlock", "truss", "pvcu", "payload",
] as const;

/** Computers bucketed by group, in display order; unknown groups go last. */
export function computersByGroup(
  telemetry: ISSTelemetry
): Array<{ group: string; items: ISSTelemetry["systems"]["mdms"] }> {
  const buckets = new Map<string, ISSTelemetry["systems"]["mdms"]>();
  for (const m of telemetry.systems.mdms) {
    if (!buckets.has(m.group)) buckets.set(m.group, []);
    buckets.get(m.group)!.push(m);
  }
  const known: string[] = COMPUTER_GROUPS.filter((g) => buckets.has(g));
  const extra = [...buckets.keys()].filter((g) => !known.includes(g));
  return [...known, ...extra].map((group) => ({ group, items: buckets.get(group)! }));
}

/** The words the one-line system tiles show for readings NASA sends as codes. */
export interface TileWords {
  /** Where Canadarm2 is anchored */
  armBase: string;
  /** What the arm's free end is doing */
  armFreeEnd: string;
  /** The airlock's depressurization pump */
  pump: string;
  /** How full the gyroscopes are, 0 to 100 */
  momentumPercent: number;
}

/**
 * The tiles on the Overview and the wall display, decoded the same way as the
 * Systems view, so a tile never shows a bare code such as "7".
 */
export function tileWords(telemetry: ISSTelemetry): TileWords {
  return {
    armBase: decodeArmBase(telemetry.robotics.ssrms.baseLocation),
    armFreeEnd: decodeArmTip(telemetry.robotics.ssrms.tipLeeStatus).label,
    pump: decodePump(telemetry.airlock.crewLockPump).label,
    momentumPercent: momentumPercent(telemetry),
  };
}
