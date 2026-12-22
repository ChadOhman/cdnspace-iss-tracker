/**
 * Tests for the Systems view: the channel catalog, status decoding and the
 * summary rules, exercised with the sample readings.
 */
import { describe, it, expect } from "@jest/globals";
import { CHANNEL_IDS, deriveTelemetry } from "@/lib/telemetry/lightstreamer-client";
import { CHANNEL_CATALOG, CHANNEL_GROUPS, channelInfo } from "@/lib/telemetry/channel-catalog";
import {
  decodeCharger,
  decodeChargerSlot,
  decodeProcessor,
  decodePump,
  decodeValve,
  OGS_STATUS,
  UPA_STATUS,
  WPA_STATUS,
} from "@/lib/telemetry/status-codes";
import {
  AIR_SCALE,
  airlockActivity,
  chamberState,
  chargerSlots,
  co2Tone,
  computerHealth,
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
