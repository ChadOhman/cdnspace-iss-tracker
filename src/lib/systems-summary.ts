/**
 * Rules that turn raw station telemetry into the at-a-glance judgements shown
 * in the redesigned Systems view. Kept free of React so they can be tested.
 *
 * A judgement is only made where the tracker already had a rule for it. Where
 * there is none, the value is shown without a colour.
 */

import type { ISSTelemetry } from "@/lib/types";
import {
  decodeChargerSlot,
  decodeProcessor,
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
