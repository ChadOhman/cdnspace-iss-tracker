/**
 * Made-up but plausible channel readings, for building and testing the Systems
 * view while NASA's feed is not sending data.
 *
 * NOT real telemetry. It is loaded only in development (see
 * useSampleTelemetry) and by tests; it never reaches the production site.
 */

import { CHANNEL_CATALOG } from "@/lib/telemetry/channel-catalog";
import type { LightstreamerChannel } from "@/lib/types";

export const SAMPLE_SCENARIOS = ["quiet", "spacewalk", "arrival", "trouble"] as const;
export type SampleScenario = (typeof SAMPLE_SCENARIOS)[number];

export function isSampleScenario(value: string | null): value is SampleScenario {
  return (SAMPLE_SCENARIOS as readonly string[]).includes(value ?? "");
}

const QUIET: Record<string, string> = {
  // Power
  USLAB000058: "84.2",
  P4000001: "160.4", P4000002: "-48.1", P4000004: "160.1", P4000005: "-46.7", P4000007: "212.4", P4000008: "4.2",
  P6000001: "159.8", P6000002: "-44.9", P6000004: "160.6", P6000005: "-47.3", P6000007: "148.0", P6000008: "3.1",
  S4000001: "160.2", S4000002: "-49.5", S4000004: "159.9", S4000005: "-45.2", S4000007: "31.7", S4000008: "5.6",
  S6000001: "160.5", S6000002: "-46.0", S6000004: "160.0", S6000005: "-48.8", S6000007: "327.9", S6000008: "2.4",
  S0000003: "184.3", S0000004: "175.6",
  P4000003: "1", P4000006: "1", P6000003: "1", P6000006: "1", S4000003: "1", S4000006: "1", S6000003: "1", S6000006: "1",
  // Cabin air: Tranquility (Node 3) and Destiny
  NODE3000001: "160.3", NODE3000002: "574.6", NODE3000003: "2.61",
  USLAB000053: "158.9", USLAB000054: "577.2", USLAB000055: "2.74",
  // Water recovery
  NODE3000004: "16", NODE3000005: "38", NODE3000006: "4", NODE3000007: "3",
  NODE3000008: "24", NODE3000009: "81", NODE3000010: "1", NODE3000011: "2.57",
  // Cabin temperatures and coolant
  NODE1000001: "22.8", NODE2000006: "23.1", NODE2000007: "21.4", NODE2000001: "17.2", NODE2000002: "9.6",
  NODE3000013: "22.4", NODE3000012: "20.9", NODE3000017: "17.0", NODE3000019: "9.8",
  USLAB000059: "22.9", USLAB000060: "21.7", USLAB000061: "22.6", USLAB000056: "71", USLAB000057: "68",
  S1000001: "3812", S1000002: "2103", S1000003: "3.9", P1000001: "3790", P1000002: "2098", P1000003: "4.1",
  // Attitude
  USLAB000001: "1", USLAB000002: "1", USLAB000003: "1", USLAB000004: "1", USLAB000005: "4",
  USLAB000009: "4480", USLAB000010: "23.4", USLAB000012: "3", USLAB000038: "19140", USLAB000039: "419725",
  USLAB000022: "0.6", USLAB000023: "-2.1", USLAB000024: "-3.8",
  Z1000009: "6600", Z1000010: "6601", Z1000011: "6599", Z1000012: "6600",
  // Comms
  Z1000013: "1", S1000009: "1", USLAB000088: "1", USLAB000089: "1",
  // Canadarm2
  CSASSRMS004: "-12.4", CSASSRMS005: "88.1", CSASSRMS006: "-41.7", CSASSRMS007: "96.3",
  CSASSRMS008: "-55.0", CSASSRMS009: "172.2", CSASSRMS010: "10.9",
  // Airlock: both chambers at cabin pressure, nothing in use
  AIRLOCK000049: "758.4", AIRLOCK000054: "759.1", AIRLOCK000047: "0",
  AIRLOCK000050: "0", AIRLOCK000051: "1", AIRLOCK000052: "0",
  AIRLOCK000055: "2389", AIRLOCK000056: "861", AIRLOCK000057: "2103",
  // Rotary joints and cabin air units
  S0000001: "12.4", S0000002: "-8.9", S0000006: "5", S0000007: "5", S0000008: "5", S0000009: "5",
  NODE2000003: "5", NODE3000018: "5", USLAB000064: "5", USLAB000065: "4",
  // Guidance sources, torques, rate errors, gyro health
  USLAB000013: "1", USLAB000014: "1", USLAB000015: "4", USLAB000016: "1", USLAB000017: "0", USLAB000086: "1",
  USLAB000006: "0.4", USLAB000007: "-1.2", USLAB000008: "0.7",
  USLAB000025: "0.0003", USLAB000026: "-0.0001", USLAB000027: "0.0002",
  USLAB000045: "24.1", USLAB000046: "23.2", USLAB000047: "25.0", USLAB000048: "23.9",
  USLAB000049: "24.6", USLAB000050: "23.5", USLAB000051: "24.3", USLAB000052: "23.1",
  Z1000001: "0.012", Z1000002: "0.010", Z1000003: "0.014", Z1000004: "0.011",
  Z1000005: "0.41", Z1000006: "0.39", Z1000007: "0.43", Z1000008: "0.40",
  // Antennas, audio and video routing
  S1000004: "112.4", S1000005: "31.0", P1000004: "-64.2", P1000005: "18.7", P1000007: "0",
  Z1000014: "42.6", Z1000015: "-7.3",
  USLAB000092: "1", USLAB000093: "1", USLAB000094: "0", USLAB000095: "37", USLAB000096: "68", USLAB000101: "1",
  // Canadarm2 base and tip, mobile transporter
  CSASSRMS002: "7", CSASSRMS003: "0", CSASSRMS011: "0", CSAMT000001: "1540",
  // Russian segment: standard mode, gyros in control, three ports occupied
  RUSSEG000001: "7", RUSSEG000021: "1", RUSSEG000025: "2",
  RUSSEG000014: "1", RUSSEG000015: "1", RUSSEG000018: "1", RUSSEG000020: "1",
};

/** A spacewalk being prepared: crew lock part-way down, two suits and the chargers in use. */
const SPACEWALK: Record<string, string> = {
  AIRLOCK000049: "412.0", AIRLOCK000047: "1", AIRLOCK000050: "1",
  AIRLOCK000001: "871.5", AIRLOCK000002: "1.32", AIRLOCK000003: "864.0", AIRLOCK000004: "1.28",
  AIRLOCK000007: "5820", AIRLOCK000008: "0.21", AIRLOCK000009: "5790", AIRLOCK000010: "0.19",
  AIRLOCK000011: "28.1", AIRLOCK000012: "3.4", AIRLOCK000013: "28.0", AIRLOCK000014: "1.1",
  AIRLOCK000023: "1", AIRLOCK000024: "1", AIRLOCK000025: "2", AIRLOCK000026: "17",
  AIRLOCK000029: "2", AIRLOCK000030: "1", AIRLOCK000031: "6",
  // One flagged computer and a processor at rest, to exercise the warning styles
  USLAB000071: "1", NODE3000004: "32",
  // Russian segment in spacewalk mode, UHF voice radios on
  RUSSEG000001: "5", USLAB000099: "1", USLAB000100: "1",
};

/**
 * A spacecraft on approach, with a few off-normal values added to exercise the
 * alarm, warning and Kurs layouts. Not a realistic combination.
 */
const ARRIVAL: Record<string, string> = {
  RUSSEG000001: "4", USLAB000086: "8", RUSSEG000012: "1",
  RUSSEG000002: "1", RUSSEG000008: "1", RUSSEG000009: "1", RUSSEG000010: "1",
  RUSSEG000005: "1250", RUSSEG000006: "-0.45",
  USLAB000009: "11867", USLAB000010: "62.0", USLAB000042: "3",
  NODE2000003: "2", S0000008: "4", USLAB000056: "41",
  CSASSRMS002: "4", CSASSRMS011: "2",
};

/**
 * Off-normal readings side by side, to exercise the warning styles: stale
 * air, no guidance sources, a radio out of sync and charger slots that have
 * stopped or failed. Not a realistic combination.
 */
const TROUBLE: Record<string, string> = {
  // CO₂ elevated in Tranquility and high in Destiny
  NODE3000003: "5.20", USLAB000055: "7.40",
  // No navigation, rate or position source
  USLAB000013: "0", USLAB000014: "0", USLAB000015: "0",
  // Space-to-space radio not in sync
  USLAB000101: "0",
  // One charger on: a slot charging, one stopped by its switch, one over temperature
  AIRLOCK000011: "28.1", AIRLOCK000012: "2.2",
  AIRLOCK000023: "1", AIRLOCK000024: "3", AIRLOCK000025: "6",
};

const EXTRA: Record<SampleScenario, Record<string, string>> = {
  quiet: {},
  spacewalk: SPACEWALK,
  arrival: ARRIVAL,
  trouble: TROUBLE,
};

/** Every subscribed channel with a sample value; unlisted channels read "0". */
export function sampleChannels(
  scenario: SampleScenario = "quiet",
  now: number = Date.now()
): Record<string, LightstreamerChannel> {
  const values = { ...QUIET, ...EXTRA[scenario] };
  const channels: Record<string, LightstreamerChannel> = {};
  for (const { id } of CHANNEL_CATALOG) {
    channels[id] = { value: values[id] ?? "0", status: "24", timestamp: now };
  }
  return channels;
}
