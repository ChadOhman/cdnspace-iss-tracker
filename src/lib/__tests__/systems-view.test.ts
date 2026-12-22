/**
 * Tests for the Systems view: the channel catalog, status decoding and the
 * summary rules, exercised with the sample readings.
 */
import { describe, it, expect } from "@jest/globals";
import { CHANNEL_IDS, deriveTelemetry } from "@/lib/telemetry/lightstreamer-client";
import { CHANNEL_CATALOG, CHANNEL_GROUPS, channelInfo } from "@/lib/telemetry/channel-catalog";
import {
  decodeArmBase,
  decodeArmEnd,
  decodeArmTip,
  decodeCcaa,
  decodeCharger,
  decodeChargerSlot,
  decodeComputer,
  decodeJointMode,
  decodeProcessor,
  decodePump,
  decodeRsAttitudeMode,
  decodeRsDynamicMode,
  decodeRsStationMode,
  isSourceMissing,
  judgeGnc,
  decodeValve,
  OGS_STATUS,
  UPA_STATUS,
  WPA_STATUS,
} from "@/lib/telemetry/status-codes";
import { TRANSLATIONS, type Locale } from "@/lib/i18n";
import {
  AIR_SCALE,
  BAR_SCALE,
  RS_PORT_LABEL,
  airlockActivity,
  attitudeTone,
  chamberState,
  chargerSlots,
  co2Tone,
  computerHealth,
  computersByGroup,
  coolantTone,
  momentumPercent,
  momentumTone,
  russianSegment,
  tileWords,
  isSuitOnStandby,
  scalePercent,
  waterTone,
  worstTone,
} from "@/lib/systems-summary";
import { sampleChannels } from "@/components/next/sample-telemetry";
import { formatReading } from "@/components/next/ReadingsTable";

describe("channel catalog", () => {
  it("describes exactly the channels the tracker subscribes to", () => {
    const catalogued = CHANNEL_CATALOG.map((c) => c.id).sort();
    expect(catalogued).toEqual([...CHANNEL_IDS].sort());
  });

  it("has no duplicate ids and only known groups", () => {
    const ids = CHANNEL_CATALOG.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const c of CHANNEL_CATALOG) {
      expect(CHANNEL_GROUPS).toContain(c.group);
      expect(c.label.trim()).not.toBe("");
    }
  });

  it("looks a channel up by id", () => {
    expect(channelInfo("NODE3000005")?.group).toBe("air");
    expect(channelInfo("NOT_A_CHANNEL")).toBeUndefined();
  });
});

describe("status decoding", () => {
  it("names processor states and judges them", () => {
    expect(decodeProcessor(OGS_STATUS, "1")).toEqual({ label: OGS_STATUS["1"], tone: "ok" });
    expect(decodeProcessor(UPA_STATUS, "32").tone).toBe("info");
    expect(decodeProcessor(WPA_STATUS, "").label).toBe("—");
    expect(decodeProcessor(WPA_STATUS, "99")).toEqual({ label: "Code 99", tone: "none" });
  });

  it("decodes valves, the pump and chargers", () => {
    expect(decodeValve("0").label).toBe("Closed");
    expect(decodeValve("1").label).toBe("Open");
    expect(decodeValve("3").tone).toBe("bad");
    expect(decodePump("1").label).toBe("On");
    expect(decodePump("2").tone).toBe("bad");
    expect(decodeCharger(0).tone).toBe("ok");
    expect(decodeChargerSlot(1).label).toBe("Charging");
    expect(decodeChargerSlot(2).label).toBe("Complete");
  });
});

describe("systems summary", () => {
  const quiet = deriveTelemetry(sampleChannels("quiet", 0));
  const spacewalk = deriveTelemetry(sampleChannels("spacewalk", 0));

  it("places a value on a meter and clamps it", () => {
    expect(scalePercent(160, AIR_SCALE.o2)).toBeCloseTo(50);
    expect(scalePercent(-5, AIR_SCALE.co2)).toBe(0);
    expect(scalePercent(999, AIR_SCALE.co2)).toBe(100);
  });

  it("judges carbon dioxide", () => {
    expect(co2Tone(2.6)).toBe("ok");
    expect(co2Tone(5)).toBe("warn");
    expect(co2Tone(8)).toBe("bad");
  });

  it("names a chamber's state from its pressure", () => {
    expect(chamberState(758)).toBe("pressurized");
    expect(chamberState(412)).toBe("partial");
    expect(chamberState(3)).toBe("vacuum");
  });

  it("treats a suit with no pressure or current as on standby", () => {
    expect(isSuitOnStandby(0, 0)).toBe(true);
    expect(isSuitOnStandby(871.5, 1.32)).toBe(false);
  });

  it("picks the worst of several judgements", () => {
    expect(worstTone(["ok", "none", "warn"])).toBe("warn");
    expect(worstTone(["ok", "bad", "warn"])).toBe("bad");
    expect(worstTone(["none"])).toBe("none");
  });

  it("reports a quiet airlock as quiet", () => {
    const activity = airlockActivity(quiet);
    expect(activity).toMatchObject({ quiet: true, depressurized: false, pumpOn: false, suitsInUse: 0, chargersOn: false });
    expect(computerHealth(quiet)).toMatchObject({ flagged: 0, failed: 0 });
    expect(waterTone(quiet)).toBe("ok");
  });

  it("reports spacewalk preparation as activity", () => {
    const activity = airlockActivity(spacewalk);
    expect(activity).toMatchObject({ quiet: false, depressurized: true, pumpOn: true, suitsInUse: 2, chargersOn: true });
    const health = computerHealth(spacewalk);
    expect(health.flagged).toBe(1);
    expect(health.ok).toBe(health.total - 1);
    expect(chargerSlots(spacewalk.emuBatteries.bcas[0].channels)).toMatchObject({ charging: 2, complete: 1 });
    expect(chargerSlots(spacewalk.emuBatteries.bcas[1].channels).faults).toBe(1);
  });
});

describe("readings table values", () => {
  it("shows values as sent, trimming only long decimals", () => {
    expect(formatReading(undefined)).toBe("—");
    expect(formatReading("  ")).toBe("—");
    expect(formatReading("160.4")).toBe("160.4");
    expect(formatReading("2.5712890625")).toBe("2.571");
    expect(formatReading("STANDBY")).toBe("STANDBY");
  });
});

describe("decoding for the remaining systems", () => {
  it("names joint and air conditioner states", () => {
    expect(decodeJointMode("5")).toEqual({ label: "Autotrack", tone: "ok" });
    expect(decodeJointMode("7").tone).toBe("warn");
    expect(decodeJointMode("")).toEqual({ label: "—", tone: "none" });
    expect(decodeCcaa("5").label).toBe("On");
    expect(decodeCcaa("42")).toEqual({ label: "Code 42", tone: "none" });
  });

  it("describes Canadarm2", () => {
    expect(decodeArmBase("4")).toBe("Harmony");
    expect(decodeArmBase(" ")).toBe("—");
    expect(decodeArmBase("99")).toBe("Code 99");
    expect(decodeArmEnd("5")).toBe("End B");
    expect(decodeArmTip("2")).toEqual({ label: "Captured", tone: "ok" });
  });

  it("judges guidance values only where it has a rule", () => {
    expect(judgeGnc("CMG Attitude Control").tone).toBe("ok");
    expect(judgeGnc("Free Drift").tone).toBe("info");
    expect(judgeGnc("Russian").tone).toBe("none");
    expect(judgeGnc("").label).toBe("—");
  });

  it("decodes Russian segment modes and computers", () => {
    expect(decodeRsStationMode(7)).toEqual({ label: "Standard", tone: "ok" });
    expect(decodeRsStationMode(2).tone).toBe("bad");
    expect(decodeRsStationMode(0)).toEqual({ label: "Code 0", tone: "none" });
    expect(decodeRsAttitudeMode(1).label).toBe("LVLH SM");
    expect(decodeRsDynamicMode(7).label).toBe("Free drift");
    expect(decodeComputer(0, false).label).toBe("OK");
    expect(decodeComputer(1, false).tone).toBe("warn");
    expect(decodeComputer(3, false).tone).toBe("bad");
    expect(decodeComputer(1, true).label).toBe("On");
    expect(decodeComputer(0, true)).toEqual({ label: "Off", tone: "none" });
  });
});

describe("summary rules for the remaining systems", () => {
  const quiet = deriveTelemetry(sampleChannels("quiet", 0));
  const arrival = deriveTelemetry(sampleChannels("arrival", 0));

  it("reads gyro momentum and judges it", () => {
    expect(momentumPercent(quiet)).toBeCloseTo(23.4);
    expect(momentumTone(23.4)).toBe("ok");
    expect(momentumTone(62)).toBe("warn");
    expect(momentumTone(81)).toBe("bad");
    const noPercent = { ...quiet, attitude: { ...quiet.attitude, momentumPercent: 0 } };
    expect(momentumPercent(noPercent)).toBeCloseTo((4480 / 19140) * 100);
  });

  it("lets an alarm outrank momentum on the attitude chip", () => {
    expect(attitudeTone(quiet)).toBe("ok");
    expect(attitudeTone(arrival)).toBe("bad");
  });

  it("judges coolant fill", () => {
    expect(coolantTone(71)).toBe("none");
    expect(coolantTone(41)).toBe("warn");
    expect(coolantTone(12)).toBe("bad");
  });

  it("reads the Russian segment channels", () => {
    const rs = russianSegment(quiet);
    expect(rs.stationMode).toBe(7);
    expect(rs.kurs.active).toBe(false);
    expect(rs.ports.filter((p) => p.docked).map((p) => p.key)).toEqual(["smAft", "smNadir", "mrm1"]);
    expect(rs.hooksClosed).toBe(true);

    const approaching = russianSegment(arrival);
    expect(approaching.kurs).toMatchObject({ active: true, set1: true, capture: true, rangeM: 1250, failure: false });
    expect(approaching.kurs.rangeRateMs).toBeCloseTo(-0.45);
    expect(approaching.dockingFlag).toBe(true);
  });

  it("groups every computer exactly once, in display order", () => {
    const groups = computersByGroup(quiet);
    const count = groups.reduce((sum, g) => sum + g.items.length, 0);
    expect(count).toBe(quiet.systems.mdms.length);
    expect(groups[0].group).toBe("cnc");
    expect(groups.map((g) => g.group)).toContain("pvcu");
  });
});

describe("one-line system tiles", () => {
  const quiet = deriveTelemetry(sampleChannels("quiet", 0));
  const spacewalk = deriveTelemetry(sampleChannels("spacewalk", 0));
  const arrival = deriveTelemetry(sampleChannels("arrival", 0));

  it("shows words where NASA sends codes", () => {
    // The readings themselves are bare codes.
    expect(quiet.robotics.ssrms.baseLocation).toBe("7");
    expect(quiet.robotics.ssrms.tipLeeStatus).toBe("0");
    expect(quiet.airlock.crewLockPump).toBe("0");

    expect(tileWords(quiet)).toMatchObject({
      armBase: decodeArmBase("7"),
      armFreeEnd: "Released",
      pump: "Off",
    });
    expect(tileWords(spacewalk).pump).toBe("On");
    expect(tileWords(arrival).armFreeEnd).toBe(decodeArmTip("2").label);
  });

  it("never shows a bare number for a coded reading", () => {
    for (const telemetry of [quiet, spacewalk, arrival]) {
      const words = tileWords(telemetry);
      for (const word of [words.armBase, words.armFreeEnd, words.pump]) {
        expect(word).not.toMatch(/^\d+$/);
      }
    }
  });

  it("agrees with the Systems view about how full the gyroscopes are", () => {
    expect(tileWords(quiet).momentumPercent).toBeCloseTo(momentumPercent(quiet));
    // NASA's percentage channel empty: worked out from the two momentum readings, not 0.
    const noPercent = { ...quiet, attitude: { ...quiet.attitude, momentumPercent: 0 } };
    expect(tileWords(noPercent).momentumPercent).toBeCloseTo((4480 / 19140) * 100);
  });
});

describe("guidance sources", () => {
  it("flags a source that reports none", () => {
    expect(isSourceMissing("None")).toBe(true);
    expect(isSourceMissing(" none ")).toBe(true);
  });

  it("does not judge a named source or an empty reading", () => {
    for (const value of ["GPS 1", "GPS 2", "Russian Segment", "RGA 1", ""]) {
      expect(isSourceMissing(value)).toBe(false);
    }
  });
});

describe("the trouble sample", () => {
  const trouble = deriveTelemetry(sampleChannels("trouble", 0));

  it("carries each warning the Systems view has to show", () => {
    expect(co2Tone(trouble.eclss.co2Mmhg)).toBe("warn");
    expect(co2Tone(trouble.eclss.uslabCo2Mmhg)).toBe("bad");
    expect(isSourceMissing(trouble.attitude.navSource)).toBe(true);
    expect(isSourceMissing(trouble.attitude.rateSource)).toBe(true);
    expect(isSourceMissing(trouble.attitude.stateVectorSource)).toBe(true);
    expect(trouble.comms.frameSyncLock).toBe(false);
    expect(trouble.emuBatteries.active).toBe(true);
    expect(trouble.emuBatteries.bcas[0].channels.slice(0, 3).map((slot) => decodeChargerSlot(slot).tone)).toEqual([
      "info",
      "warn",
      "bad",
    ]);
  });

  it("leaves the quiet sample free of those warnings", () => {
    const quiet = deriveTelemetry(sampleChannels("quiet", 0));
    expect(co2Tone(quiet.eclss.co2Mmhg)).toBe("ok");
    expect(isSourceMissing(quiet.attitude.navSource)).toBe(false);
    expect(quiet.comms.frameSyncLock).toBe(true);
  });
});

describe("bars beside a reading", () => {
  const quiet = deriveTelemetry(sampleChannels("quiet", 0));
  const spacewalk = deriveTelemetry(sampleChannels("spacewalk", 0));

  it("places each airlock tank on its own scale", () => {
    expect(scalePercent(quiet.airlock.o2HighTank, BAR_SCALE.o2HighPsi)).toBeCloseTo((2389 / 14000) * 100);
    expect(scalePercent(quiet.airlock.o2LowTank, BAR_SCALE.o2LowPsi)).toBeCloseTo((861 / 5000) * 100);
    expect(scalePercent(quiet.airlock.n2Tank, BAR_SCALE.n2Psi)).toBeCloseTo((2103 / 10000) * 100);
  });

  it("shows a chamber emptying as a shorter bar", () => {
    const full = scalePercent(quiet.airlock.crewLockPressureMmhg, BAR_SCALE.chamberMmhg);
    const partial = scalePercent(spacewalk.airlock.crewLockPressureMmhg, BAR_SCALE.chamberMmhg);
    expect(full).toBeCloseTo((758.4 / 800) * 100);
    expect(partial).toBeCloseTo((412 / 800) * 100);
    expect(partial).toBeLessThan(full);
  });

  it("keeps a solar channel's bar inside its track", () => {
    // 160.4 V is just over the scale: the bar is full, not wider than its track.
    expect(scalePercent(quiet.solarArrays.p4.voltage2B, BAR_SCALE.arrayVolts)).toBe(100);
    expect(scalePercent(0, BAR_SCALE.arrayVolts)).toBe(0);
    expect(scalePercent(-5, BAR_SCALE.arrayVolts)).toBe(0);
    expect(scalePercent(Number.NaN, BAR_SCALE.arrayVolts)).toBe(0);
  });
});

describe("explanations behind the ? buttons", () => {
  const locales: Locale[] = ["en", "fr"];
  const section = (locale: Locale, name: string) =>
    (TRANSLATIONS[locale] as Record<string, Record<string, string>>)[name];
  const hintKeys = (locale: Locale) => Object.keys(section(locale, "sys")).filter((key) => key.endsWith("Hint")).sort();

  it("has the same explanations in both languages", () => {
    expect(hintKeys("en").length).toBeGreaterThanOrEqual(24);
    expect(hintKeys("fr")).toEqual(hintKeys("en"));
  });

  it("writes each one as a full sentence, without an em dash", () => {
    for (const locale of locales) {
      const texts = [...hintKeys(locale).map((key) => section(locale, "sys")[key]), section(locale, "next").betaHint];
      for (const text of texts) {
        expect(text.length).toBeGreaterThan(40);
        expect(text.endsWith(".")).toBe(true);
        expect(text).not.toContain("\u2014");
      }
    }
  });

  it("explains every Russian docking port the telemetry reports", () => {
    const ports = russianSegment(deriveTelemetry(sampleChannels("quiet", 0))).ports;
    expect(ports).toHaveLength(7);
    for (const port of ports) {
      const label = RS_PORT_LABEL[port.key];
      expect(label).toMatch(/^sys\./);
      const key = label.replace("sys.", "");
      for (const locale of locales) {
        expect(section(locale, "sys")[key]).toBeTruthy();
        expect(section(locale, "sys")[`${key}Hint`]).toBeTruthy();
      }
    }
  });

  it("has the words the hint button and the bar notes need", () => {
    for (const locale of locales) {
      for (const key of ["hintAbout", "barNote", "voltageBarNote"]) {
        expect(section(locale, "sys")[key]).toBeTruthy();
      }
    }
  });
});
