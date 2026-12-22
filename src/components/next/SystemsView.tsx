"use client";

import { memo } from "react";
import { useLocale } from "@/context/LocaleContext";
import { useUnits } from "@/context/UnitsContext";
import { regionVisibility } from "@/lib/tdrs";
import type { ISSTelemetry, OrbitalState } from "@/lib/types";
import {
  decodeArmTip,
  decodeCharger,
  decodeChargerSlot,
  decodeProcessor,
  decodePump,
  decodeRsStationMode,
  decodeValve,
  OGS_STATUS,
  UPA_STATUS,
  WPA_STATUS,
  type DecodedState,
  type Tone,
} from "@/lib/telemetry/status-codes";
import {
  AIR_SCALE,
  BAR_SCALE,
  airlockActivity,
  attitudeTone,
  chamberState,
  chargerSlots,
  co2Tone,
  computerHealth,
  isSuitOnStandby,
  russianSegment,
  scalePercent,
  TYPICAL_RANGE,
  waterTone,
  worstTone,
} from "@/lib/systems-summary";
import { ReadingsTable } from "./ReadingsTable";
import { AttitudeCard, CommsCard } from "./AttitudeCommsCards";
import { PowerCard, ThermalCard } from "./PowerThermalCards";
import { ComputersCard, RoboticsCard, RussianCard } from "./StationCards";
import { Bar, CardHeading, Row, StatePill, TONE_WORD, useHint, Waiting } from "./SystemsParts";

interface SystemsViewProps {
  telemetry: ISSTelemetry | null;
  orbital: OrbitalState | null;
}

/**
 * Memoised so the cards redraw only when a new telemetry message arrives and
 * the glance strip when the orbit updates, not on the shell's once-a-second
 * clock tick.
 */
export const SystemsView = memo(function SystemsView({ telemetry, orbital }: SystemsViewProps) {
  return (
    <>
      <GlanceStrip telemetry={telemetry} orbital={orbital} />
      <SystemCards telemetry={telemetry} />
    </>
  );
});

const SystemCards = memo(function SystemCards({ telemetry }: { telemetry: ISSTelemetry | null }) {
  const { t } = useLocale();

  return (
    <>
      {/* Without telemetry the cards hold one line each, so they sit in a grid. */}
      <div className={telemetry ? "nx-systems" : "nx-systems nx-systems-waiting"}>
        <section className="nx-card nx-col" aria-labelledby="nx-air-water">
          <CardHeading id="nx-air-water" title={t("sys.airWater")} sub={t("sys.airWaterSub")} />
          {telemetry ? <AirAndWater telemetry={telemetry} /> : <Waiting />}
        </section>

        <section className="nx-card nx-col" aria-labelledby="nx-airlock">
          <CardHeading id="nx-airlock" title={t("sys.airlockSuits")} sub={t("sys.airlockSub")} />
          {telemetry ? <AirlockAndSuits telemetry={telemetry} /> : <Waiting />}
        </section>

        <PowerCard telemetry={telemetry} />
        <ThermalCard telemetry={telemetry} />
        <AttitudeCard telemetry={telemetry} />
        <CommsCard telemetry={telemetry} />
        <RoboticsCard telemetry={telemetry} />
        <RussianCard telemetry={telemetry} />
        <ComputersCard telemetry={telemetry} />
      </div>

      <ReadingsTable channels={telemetry?.channels ?? null} />
    </>
  );
});

/** Which card each at-a-glance chip jumps to. */
const CHIP_TARGET: Record<string, string> = {
  air: "nx-air-water",
  water: "nx-air-water",
  power: "nx-power",
  thermal: "nx-thermal",
  attitude: "nx-attitude",
  comms: "nx-comms",
  computers: "nx-computers",
  airlock: "nx-airlock",
  robotics: "nx-robotics",
  russian: "nx-russian",
};

function jumpTo(id: string) {
  const target = document.getElementById(id);
  if (!target) return;
  const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  target.scrollIntoView({ block: "start", behavior: calm ? "auto" : "smooth" });
}

// ─── At a glance ─────────────────────────────────────────────────────────────

interface Glance {
  key: string;
  name: string;
  value: string;
  tone: Tone;
}

function GlanceStrip({ telemetry, orbital }: { telemetry: ISSTelemetry | null; orbital: OrbitalState | null }) {
  const { t } = useLocale();
  const { temperature } = useUnits();

  const relays = orbital ? regionVisibility(orbital.lon, orbital.altitude).filter((r) => r.inView).length : null;
  const comms = relays === null ? "—" : relays === 0 ? t("sys.relaysNone") : `${relays}/3 ${t("sys.relays")}`;
  // With no relay satellite in view the station cannot reach the ground.
  const commsTone: Tone = relays === 0 ? "bad" : "none";

  let items: Glance[];
  if (telemetry) {
    const e = telemetry.eclss;
    const temp = temperature(telemetry.temperatureC);
    const computers = computerHealth(telemetry);
    const activity = airlockActivity(telemetry);
    items = [
      {
        key: "air",
        name: t("sys.air"),
        value: `CO₂ ${e.co2Mmhg.toFixed(1)} mmHg`,
        tone: worstTone([co2Tone(e.co2Mmhg), e.uslabCo2Mmhg > 0 ? co2Tone(e.uslabCo2Mmhg) : "none"]),
      },
      {
        key: "water",
        name: t("sys.water"),
        value: `${e.cleanWaterPercent.toFixed(0)}% ${t("sys.clean")}`,
        tone: waterTone(telemetry),
      },
      { key: "power", name: t("sys.power"), value: `${telemetry.powerKw.toFixed(1)} kW`, tone: "none" },
      {
        key: "thermal",
        name: t("sys.thermal"),
        value: `${temp.value.toFixed(1)} ${temp.unit} ${t("sys.cabin")}`,
        tone: "none",
      },
      {
        key: "attitude",
        name: t("sys.attitude"),
        value:
          telemetry.attitude.stationAlarm !== 0 || telemetry.attitude.gyroAlarm !== 0
            ? t("sys.alarmShort")
            : `${telemetry.attitude.cmgsOnline}/4 ${t("sys.gyros")}`,
        tone: attitudeTone(telemetry),
      },
      { key: "comms", name: t("sys.comms"), value: comms, tone: commsTone },
      {
        key: "computers",
        name: t("sys.computers"),
        value: `${computers.ok}/${computers.total} ${t("sys.computersOk")}`,
        tone: computers.failed > 0 ? "bad" : computers.flagged > 0 ? "warn" : "ok",
      },
      {
        key: "airlock",
        name: t("sys.airlock"),
        value: activity.quiet ? t("sys.quietShort") : t("sys.activeShort"),
        tone: activity.quiet ? "none" : "info",
      },
      {
        key: "robotics",
        name: t("sys.robotics"),
        value: t("sys.armFreeEndIs").replace("{state}", decodeArmTip(telemetry.robotics.ssrms.tipLeeStatus).label),
        tone: "none",
      },
      {
        key: "russian",
        name: t("sys.russian"),
        value: decodeRsStationMode(russianSegment(telemetry).stationMode).label,
        tone: decodeRsStationMode(russianSegment(telemetry).stationMode).tone,
      },
    ];
  } else {
    // Only relay coverage is worked out here; everything else needs NASA's feed.
    items = [
      "air",
      "water",
      "power",
      "thermal",
      "attitude",
      "comms",
      "computers",
      "airlock",
      "robotics",
      "russian",
    ].map((key) => ({
      key,
      name: t(`sys.${key}`),
      value: key === "comms" ? comms : "—",
      tone: key === "comms" ? commsTone : ("none" as Tone),
    }));
  }

  return (
    <ul className="nx-glance" aria-label={t("sys.glance")}>
      {items.map((item) => {
        const word = TONE_WORD[item.tone];
        return (
          <li key={item.key}>
            <button type="button" className="nx-glance-item" onClick={() => jumpTo(CHIP_TARGET[item.key])}>
              <span className={`nx-dot nx-dot-tone-${item.tone}`} aria-hidden="true" />
              <span className="nx-label">{item.name}</span>
              <span className="nx-glance-value">
                {item.value}
                {word && <span className="nx-sr"> ({t(word)})</span>}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

// ─── Air & water ─────────────────────────────────────────────────────────────

function AirAndWater({ telemetry }: { telemetry: ISSTelemetry }) {
  const { t } = useLocale();
  const { pressure } = useUnits();
  const e = telemetry.eclss;
  const total = pressure(telemetry.pressurePsi);

  const upa = decodeProcessor(UPA_STATUS, e.upaStatus);
  const wpa = decodeProcessor(WPA_STATUS, e.wpaStatus);
  const ogs = decodeProcessor(OGS_STATUS, e.ogsStatus);

  return (
    <div className="nx-air-water">
      <div className="nx-col">
        <h3 className="nx-h3">{t("sys.cabinAir")}</h3>
        <div className="nx-air">
          <AirRow
            name={t("sys.oxygen")}
            symbol="O₂"
            scale={AIR_SCALE.o2}
            band={TYPICAL_RANGE.o2}
            node3={e.o2Mmhg}
            destiny={e.uslabO2Mmhg}
          />
          <AirRow
            name={t("sys.co2")}
            symbol="CO₂"
            scale={AIR_SCALE.co2}
            band={TYPICAL_RANGE.co2}
            node3={e.co2Mmhg}
            destiny={e.uslabCo2Mmhg}
            digits={2}
            judge={co2Tone}
          />
          <AirRow name={t("sys.nitrogen")} symbol="N₂" scale={AIR_SCALE.n2} node3={e.n2Mmhg} destiny={e.uslabN2Mmhg} />
          <AirRow
            name={t("sys.totalPressure")}
            scale={AIR_SCALE.total}
            band={TYPICAL_RANGE.total}
            node3={e.totalMmhg}
            extra={`${total.value.toFixed(1)} ${total.unit}`}
          />
        </div>
        <p className="nx-legend">
          <span>
            <span className="nx-meter-dot nx-meter-dot-a nx-legend-mark" /> {t("sys.tranquility")}
          </span>
          <span>
            <span className="nx-meter-dot nx-meter-dot-b nx-legend-mark" /> {t("sys.destiny")}
          </span>
          <span>
            <span className="nx-meter-band nx-legend-band" /> {t("sys.typicalRange")}
          </span>
        </p>
        <p className="nx-footnote">{t("sys.bandNote")}</p>

        <h3 className="nx-h3">{t("sys.labVacuum")}</h3>
        <div className="nx-valves">
          <Row name={t("sys.vrs")} hint={t("sys.vrsHint")}>
            <StatePill state={decodeValve(telemetry.lab.vrsValvePosition)} />
          </Row>
          <Row name={t("sys.ves")} hint={t("sys.vesHint")}>
            <StatePill state={decodeValve(telemetry.lab.vesValvePosition)} />
          </Row>
        </div>
      </div>

      <div className="nx-col">
        <h3 className="nx-h3">{t("sys.waterLoop")}</h3>
        <ol className="nx-loop">
          <LoopTank step={1} name={t("sys.urineTank")} percent={e.urinePercent} />
          <LoopProcessor step={2} name={t("sys.urineProcessor")} state={upa} />
          <LoopTank step={3} name={t("sys.wasteTank")} percent={e.wasteWaterPercent} />
          <LoopProcessor step={4} name={t("sys.waterProcessor")} state={wpa} />
          <LoopTank step={5} name={t("sys.cleanTank")} percent={e.cleanWaterPercent} clean />
          <LoopProcessor
            step={6}
            name={t("sys.oxygenGenerator")}
            state={ogs}
            detail={e.o2GenRate > 0 ? `${e.o2GenRate.toFixed(2)} mg/s ${t("sys.oxygenRate")}` : undefined}
          />
        </ol>
        <p className="nx-footnote">{t("sys.waterLoopSub")}</p>
      </div>
    </div>
  );
}

interface AirRowProps {
  name: string;
  symbol?: string;
  scale: readonly [number, number];
  band?: readonly [number, number];
  /** Tranquility (Node 3) reading, mmHg */
  node3: number;
  /** Destiny reading, mmHg; left out when the lab is not reporting it */
  destiny?: number;
  digits?: number;
  extra?: string;
  /** How a reading should be judged. A reading that needs attention is tinted and says so. */
  judge?: (mmhg: number) => Tone;
}

/** One reading of an air row, tinted when its level needs attention. */
function AirReading({ value, digits, mark, second, tone }: { value: number; digits: number; mark: "a" | "b"; second?: boolean; tone: Tone }) {
  const { t } = useLocale();
  const flagged = tone === "warn" || tone === "bad";
  const word = flagged ? TONE_WORD[tone] : null;
  return (
    <span className={`nx-air-reading${second ? " nx-air-second" : ""}${flagged ? ` nx-tone-${tone} nx-toned-text` : ""}`}>
      <span className={`nx-meter-dot nx-meter-dot-${mark} nx-legend-mark`} aria-hidden="true" />
      {value.toFixed(digits)}
      {word && <span className="nx-sr"> ({t(word)})</span>}
    </span>
  );
}

function AirRow({ name, symbol, scale, band, node3, destiny, digits = 1, extra, judge }: AirRowProps) {
  const showDestiny = destiny !== undefined && destiny > 0;
  return (
    <div className="nx-air-row">
      <span className="nx-air-name">
        {name}
        {symbol && <small> {symbol}</small>}
      </span>
      <span className="nx-meter" aria-hidden="true">
        {band && (
          <span
            className="nx-meter-band"
            style={{
              left: `${scalePercent(band[0], scale)}%`,
              width: `${scalePercent(band[1], scale) - scalePercent(band[0], scale)}%`,
            }}
          />
        )}
        {showDestiny && (
          <span className="nx-meter-dot nx-meter-dot-b" style={{ left: `${scalePercent(destiny, scale)}%` }} />
        )}
        <span className="nx-meter-dot nx-meter-dot-a" style={{ left: `${scalePercent(node3, scale)}%` }} />
      </span>
      <span className="nx-air-values nx-mono">
        <AirReading value={node3} digits={digits} mark="a" tone={judge ? judge(node3) : "none"} />
        {showDestiny && (
          <AirReading value={destiny} digits={digits} mark="b" second tone={judge ? judge(destiny) : "none"} />
        )}
        <small>mmHg</small>
        {extra && <small>· {extra}</small>}
      </span>
    </div>
  );
}

function LoopTank({ step, name, percent, clean = false }: { step: number; name: string; percent: number; clean?: boolean }) {
  const { t } = useLocale();
  const pct = Math.max(0, Math.min(100, percent));
  return (
    <li className="nx-loop-step">
      <span className="nx-loop-num" aria-hidden="true">
        {step}
      </span>
      <span className="nx-label">{name}</span>
      <span className="nx-tile-value">
        {pct.toFixed(0)}% <small>{t("sys.full")}</small>
      </span>
      <span className="nx-fill" aria-hidden="true">
        <span className={clean ? "nx-fill-clean" : undefined} style={{ width: `${pct}%` }} />
      </span>
    </li>
  );
}

function LoopProcessor({ step, name, state, detail }: { step: number; name: string; state: DecodedState; detail?: string }) {
  return (
    <li className="nx-loop-step">
      <span className="nx-loop-num" aria-hidden="true">
        {step}
      </span>
      <span className="nx-label">{name}</span>
      <span>
        <StatePill state={state} />
      </span>
      {detail && <span className="nx-sub">{detail}</span>}
    </li>
  );
}

// ─── Airlock & spacesuits ────────────────────────────────────────────────────

function AirlockAndSuits({ telemetry }: { telemetry: ISSTelemetry }) {
  const { t } = useLocale();
  const { pressure } = useUnits();
  const a = telemetry.airlock;
  const activity = airlockActivity(telemetry);
  const aboutChargers = useHint(t("sys.chargersHint"), t("sys.chargers"));

  const happening = [
    activity.depressurized && t("sys.actDepress"),
    activity.pumpOn && t("sys.actPump"),
    activity.suitsInUse > 0 && `${activity.suitsInUse} ${t(activity.suitsInUse === 1 ? "sys.actSuit" : "sys.actSuits")}`,
    activity.chargersOn && t("sys.actChargers"),
  ].filter((s): s is string => typeof s === "string");

  const psi = (value: number) => {
    const p = pressure(value);
    return `${Math.round(p.value).toLocaleString()} ${p.unit}`;
  };

  const suits = [
    { n: 1, p: a.emu1O2Pressure, c: a.emu1O2Current, sp: a.emu1SecO2Pressure, sc: a.emu1SecO2Current },
    { n: 2, p: a.emu2O2Pressure, c: a.emu2O2Current, sp: a.emu2SecO2Pressure, sc: a.emu2SecO2Current },
    { n: 3, p: a.emu3O2Pressure, c: a.emu3O2Current, sp: undefined, sc: undefined },
  ];

  return (
    <>
      <p className={activity.quiet ? "nx-quiet" : "nx-quiet nx-quiet-active"}>
        {activity.quiet ? t("sys.quiet") : `${t("sys.activity")} ${happening.join(", ")}.`}
      </p>

      <div className="nx-airlock">
        <div className="nx-tile">
          <h3 className="nx-label">{t("sys.chambers")}</h3>
          <Chamber name={t("sys.crewLock")} mmhg={a.crewLockPressureMmhg} />
          <Chamber name={t("sys.equipLock")} mmhg={a.equipLockPressureMmhg} />
          <Row name={t("sys.pump")}>
            <StatePill state={decodePump(a.crewLockPump)} />
          </Row>
        </div>

        <div className="nx-tile">
          <h3 className="nx-label">{t("sys.gasSupply")}</h3>
          <Supply
            name={t("sys.o2High")}
            tank={psi(a.o2HighTank)}
            percent={scalePercent(a.o2HighTank, BAR_SCALE.o2HighPsi)}
            valve={decodeValve(a.hiO2ValvePosition)}
          />
          <Supply
            name={t("sys.o2Low")}
            tank={psi(a.o2LowTank)}
            percent={scalePercent(a.o2LowTank, BAR_SCALE.o2LowPsi)}
            valve={decodeValve(a.loO2ValvePosition)}
          />
          <Supply
            name={t("sys.n2")}
            tank={psi(a.n2Tank)}
            percent={scalePercent(a.n2Tank, BAR_SCALE.n2Psi)}
            valve={decodeValve(a.n2ValvePosition)}
          />
        </div>

        <div className="nx-tile">
          <h3 className="nx-label">{t("sys.suits")}</h3>
          {suits.map((s) => {
            const standby = isSuitOnStandby(s.p, s.c);
            return (
              <div key={s.n} className="nx-kv">
                <span className="nx-kv-name">
                  {t("sys.suit")} {s.n}
                </span>
                <span className="nx-kv-value">
                  <StatePill
                    state={standby ? { label: t("sys.standby"), tone: "none" } : { label: t("sys.inUse"), tone: "info" }}
                  />
                </span>
                {!standby && (
                  <span className="nx-kv-detail nx-mono">
                    {t("sys.primaryO2")}: {psi(s.p)} · {s.c.toFixed(2)} A
                  </span>
                )}
                {s.sp !== undefined && s.sc !== undefined && (s.sp > 0 || s.sc > 0) && (
                  <span className="nx-kv-detail nx-mono">
                    {t("sys.backupO2")}: {psi(s.sp)} · {s.sc.toFixed(2)} A
                  </span>
                )}
              </div>
            );
          })}
        </div>

        <div className="nx-tile">
          <h3 className="nx-label">
            {t("sys.chargers")}
            {aboutChargers.button}
          </h3>
          {aboutChargers.panel}
          {telemetry.emuBatteries.active ? (
            telemetry.emuBatteries.bcas.map((bca, i) => <Charger key={i} n={i + 1} bca={bca} />)
          ) : (
            <span className="nx-sub">{t("sys.chargersOff")}</span>
          )}
        </div>
      </div>
      <p className="nx-footnote">{t("sys.barNote")}</p>
    </>
  );
}

const CHAMBER_TONE: Record<ReturnType<typeof chamberState>, Tone> = {
  pressurized: "ok",
  partial: "warn",
  vacuum: "info",
};

function Chamber({ name, mmhg }: { name: string; mmhg: number }) {
  const { t } = useLocale();
  const { pressure } = useUnits();
  const state = chamberState(mmhg);
  const converted = pressure(mmhg * 0.0193368);
  return (
    <div className="nx-kv">
      <span className="nx-kv-name">{name}</span>
      <span className="nx-kv-value">
        <StatePill state={{ label: t(`sys.${state}`), tone: CHAMBER_TONE[state] }} />
      </span>
      <Bar percent={scalePercent(mmhg, BAR_SCALE.chamberMmhg)} tone={CHAMBER_TONE[state]} />
      <span className="nx-kv-detail nx-mono">
        {mmhg.toFixed(0)} mmHg · {converted.value.toFixed(1)} {converted.unit}
      </span>
    </div>
  );
}

function Supply({ name, tank, percent, valve }: { name: string; tank: string; percent: number; valve: DecodedState }) {
  const { t } = useLocale();
  return (
    <div className="nx-kv">
      <span className="nx-kv-name">{name}</span>
      <span className="nx-kv-value nx-mono">{tank}</span>
      <Bar percent={percent} />
      <span className="nx-kv-detail">
        {t("sys.valve")}: <StatePill state={valve} />
      </span>
    </div>
  );
}

function Charger({ n, bca }: { n: number; bca: ISSTelemetry["emuBatteries"]["bcas"][number] }) {
  const { t } = useLocale();
  const summary = chargerSlots(bca.channels);
  // A slot that has stopped or failed is named in words: the squares alone
  // show nine different faults as the same red.
  const problems = bca.channels
    .map((slot, i) => ({ n: i + 1, state: decodeChargerSlot(slot) }))
    .filter((p) => p.state.tone === "bad" || p.state.tone === "warn");
  return (
    <div className="nx-kv">
      <span className="nx-kv-name">
        {t("sys.charger")} {n}
      </span>
      <span className="nx-kv-value">
        <StatePill state={decodeCharger(bca.overallStatus)} />
      </span>
      <span className="nx-kv-detail nx-mono">
        {bca.voltage.toFixed(1)} V · {bca.current.toFixed(1)} A
      </span>
      <span className="nx-slots">
        {bca.channels.map((slot, i) => {
          const state = decodeChargerSlot(slot);
          return (
            <span
              key={i}
              className={`nx-slot nx-tone-${state.tone}`}
              title={`${t("sys.slot")} ${i + 1}: ${state.label}`}
              aria-label={`${t("sys.slot")} ${i + 1}: ${state.label}`}
              role="img"
            >
              {i + 1}
            </span>
          );
        })}
      </span>
      <span className="nx-kv-detail">
        {summary.charging} {t("sys.charging")} · {summary.complete} {t("sys.complete")}
        {summary.faults > 0 ? ` · ${summary.faults} ${t(summary.faults === 1 ? "sys.fault" : "sys.faults")}` : ""}
      </span>
      {problems.map((p) => (
        <span key={p.n} className={`nx-kv-detail nx-tone-${p.state.tone} nx-toned-text`}>
          {t("sys.slot")} {p.n}
          {t("next.colon")} {p.state.label}
        </span>
      ))}
    </div>
  );
}
