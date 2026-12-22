"use client";

import { useLocale } from "@/context/LocaleContext";
import { useUnits } from "@/context/UnitsContext";
import type { ISSTelemetry } from "@/lib/types";
import { decodeCcaa, decodeJointMode } from "@/lib/telemetry/status-codes";
import { BAR_SCALE, coolantTone, scalePercent } from "@/lib/systems-summary";
import { Bar, Num, Row, StatePill, SystemCard, Tile, useHint } from "./SystemsParts";

// ─── Power ───────────────────────────────────────────────────────────────────

interface Wing {
  name: string;
  side: "port" | "starboard";
  /** [volts, amps] for the wing's two power channels, in the order NASA sends them */
  channels: Array<[number, number]>;
  rotation: number;
  incidence: number;
}

function wings(telemetry: ISSTelemetry): Wing[] {
  const s = telemetry.solarArrays;
  return [
    {
      name: "P4",
      side: "port",
      channels: [[s.p4.voltage2B, s.p4.current2B], [s.p4.voltage4B, s.p4.current4B]],
      rotation: s.p4.bgaRotation,
      incidence: s.p4.bgaIncidence,
    },
    {
      name: "P6",
      side: "port",
      channels: [[s.p6.voltage2B, s.p6.current2B], [s.p6.voltage4B, s.p6.current4B]],
      rotation: s.p6.bgaRotation,
      incidence: s.p6.bgaIncidence,
    },
    {
      name: "S4",
      side: "starboard",
      channels: [[s.s4.voltage2A, s.s4.current2A], [s.s4.voltage4A, s.s4.current4A]],
      rotation: s.s4.bgaRotation,
      incidence: s.s4.bgaIncidence,
    },
    {
      name: "S6",
      side: "starboard",
      channels: [[s.s6.voltage2A, s.s6.current2A], [s.s6.voltage4A, s.s6.current4A]],
      rotation: s.s6.bgaRotation,
      incidence: s.s6.bgaIncidence,
    },
  ];
}

export function PowerCard({ telemetry }: { telemetry: ISSTelemetry | null }) {
  const { t } = useLocale();
  return (
    <SystemCard id="nx-power" title={t("sys.power")} sub={t("sys.powerSub")} ready={telemetry !== null}>
      {telemetry && (
        <>
          <p className="nx-headline">
            <span className="nx-headline-value nx-mono">{telemetry.powerKw.toFixed(1)}</span>
            <span className="nx-headline-unit">kW</span>
            <span className="nx-sub">{t("sys.powerTotal")}</span>
          </p>
          <div className="nx-sysgrid">
            {wings(telemetry).map((wing) => (
              <Tile
                key={wing.name}
                title={t("sys.arrayTitle").replace("{name}", wing.name)}
                note={t(wing.side === "port" ? "sys.portSide" : "sys.starboardSide")}
              >
                {wing.channels.map(([volts, amps], i) => (
                  <Row
                    key={i}
                    name={`${t("sys.channel")} ${i + 1}`}
                    bar={<Bar percent={scalePercent(volts, BAR_SCALE.arrayVolts)} />}
                  >
                    <Num value={volts.toFixed(1)} unit="V" /> <span className="nx-dim">·</span>{" "}
                    <Num value={amps.toFixed(1)} unit="A" />
                  </Row>
                ))}
                <Row name={t("sys.arrayRotation")} hint={t("sys.arrayRotationHint")}>
                  <Num value={`${wing.rotation.toFixed(1)}°`} />
                </Row>
                <Row name={t("sys.sunAngle")} hint={t("sys.sunAngleHint")}>
                  <Num value={`${wing.incidence.toFixed(1)}°`} />
                </Row>
              </Tile>
            ))}
            <Tile title={t("sys.solarJoints")} note={t("sys.solarJointsNote")}>
              <Row
                name={t("sys.portSide")}
                detail={`${telemetry.solarArrays.portSarj.toFixed(1)}°`}
              >
                <StatePill state={decodeJointMode(telemetry.solarArrays.portSarjMode)} />
              </Row>
              <Row
                name={t("sys.starboardSide")}
                detail={`${telemetry.solarArrays.starboardSarj.toFixed(1)}°`}
              >
                <StatePill state={decodeJointMode(telemetry.solarArrays.starboardSarjMode)} />
              </Row>
            </Tile>
          </div>
          <p className="nx-footnote">
            {t("sys.powerNote")} {t("sys.voltageBarNote")}
          </p>
        </>
      )}
    </SystemCard>
  );
}

// ─── Thermal ─────────────────────────────────────────────────────────────────

export function ThermalCard({ telemetry }: { telemetry: ISSTelemetry | null }) {
  const { t } = useLocale();
  const { temperature, pressure, flowRate } = useUnits();

  const temp = (celsius: number) => {
    const c = temperature(celsius);
    return <Num value={c.value.toFixed(1)} unit={c.unit} />;
  };

  return (
    <SystemCard id="nx-thermal" title={t("sys.thermal")} sub={t("sys.thermalSub")} ready={telemetry !== null}>
      {telemetry && (
        <>
          <p className="nx-headline">
            <span className="nx-headline-value nx-mono">
              {temperature(telemetry.temperatureC).value.toFixed(1)}
            </span>
            <span className="nx-headline-unit">{temperature(telemetry.temperatureC).unit}</span>
            <span className="nx-sub">{t("sys.cabinAverage")}</span>
          </p>
          <h3 className="nx-h3">{t("sys.insideModules")}</h3>
          <div className="nx-sysgrid">
            <Tile title="Unity" note="Node 1">
              <Row name={t("sys.cabinTemp")}>{temp(telemetry.moduleTemps.node1Cabin)}</Row>
            </Tile>

            <Tile title="Destiny" note={t("sys.usLab")}>
              <Row name={t("sys.cabinTemp")}>{temp(telemetry.moduleTemps.uslabCabin)}</Row>
              <Row name={t("sys.cabinAirTemp")}>{temp(telemetry.moduleTemps.uslabCabinAir)}</Row>
              <Row name={t("sys.avionics")} hint={t("sys.avionicsHint")}>
                {temp(telemetry.moduleTemps.uslabAvionics)}
              </Row>
              <Coolant
                name={t("sys.coolantLow")}
                hint={t("sys.coolantLowHint")}
                percent={telemetry.moduleTemps.destinyLtlPercent}
              />
              <Coolant
                name={t("sys.coolantMid")}
                hint={t("sys.coolantMidHint")}
                percent={telemetry.moduleTemps.destinyMtlPercent}
              />
              <Row name={`${t("sys.airConditioner")} 1`}>
                <StatePill state={decodeCcaa(telemetry.moduleTemps.uslabCcaa1)} />
              </Row>
              <Row name={`${t("sys.airConditioner")} 2`}>
                <StatePill state={decodeCcaa(telemetry.moduleTemps.uslabCcaa2)} />
              </Row>
            </Tile>

            <Tile title="Harmony" note="Node 2">
              <Row name={t("sys.cabinTemp")}>{temp(telemetry.moduleTemps.node2Cabin)}</Row>
              <Row name={t("sys.avionics")} hint={t("sys.avionicsHint")}>
                {temp(telemetry.moduleTemps.node2Avionics)}
              </Row>
              <Row name={t("sys.coolantLowTemp")} hint={t("sys.coolantLowHint")}>
                {temp(telemetry.moduleTemps.node2LtlCoolant)}
              </Row>
              <Row name={t("sys.coolantMidTemp")} hint={t("sys.coolantMidHint")}>
                {temp(telemetry.moduleTemps.node2MtlCoolant)}
              </Row>
              <Row name={t("sys.airConditioner")}>
                <StatePill state={decodeCcaa(telemetry.moduleTemps.node2Ccaa)} />
              </Row>
            </Tile>

            <Tile title="Tranquility" note="Node 3">
              <Row name={t("sys.cabinTemp")}>{temp(telemetry.moduleTemps.node3Cabin)}</Row>
              <Row name={t("sys.avionics")} hint={t("sys.avionicsHint")}>
                {temp(telemetry.moduleTemps.node3Avionics)}
              </Row>
              <Row name={t("sys.coolantLowTemp")} hint={t("sys.coolantLowHint")}>
                {temp(telemetry.moduleTemps.node3LtlCoolant)}
              </Row>
              <Row name={t("sys.coolantMidTemp")} hint={t("sys.coolantMidHint")}>
                {temp(telemetry.moduleTemps.node3MtlCoolant)}
              </Row>
              <Row name={t("sys.airConditioner")}>
                <StatePill state={decodeCcaa(telemetry.moduleTemps.node3Ccaa)} />
              </Row>
            </Tile>
          </div>

          <h3 className="nx-h3">{t("sys.externalLoops")}</h3>
          <div className="nx-sysgrid nx-sysgrid-wide">
            {(
              [
                {
                  key: "A",
                  truss: "S1",
                  flow: telemetry.externalThermal.loopAFlow,
                  press: telemetry.externalThermal.loopAPressure,
                  rad: telemetry.externalThermal.loopARadiatorTemp,
                  angle: telemetry.externalThermal.trrjStarboard,
                  mode: telemetry.externalThermal.trrjLoopAMode,
                },
                {
                  key: "B",
                  truss: "P1",
                  flow: telemetry.externalThermal.loopBFlow,
                  press: telemetry.externalThermal.loopBPressure,
                  rad: telemetry.externalThermal.loopBRadiatorTemp,
                  angle: telemetry.externalThermal.trrjPort,
                  mode: telemetry.externalThermal.trrjLoopBMode,
                },
              ] as const
            ).map((loop) => {
              const flow = flowRate(loop.flow);
              const press = pressure(loop.press);
              return (
                <Tile
                  key={loop.key}
                  title={`${t("sys.externalLoop")} ${loop.key}`}
                  note={t("sys.onTruss").replace("{name}", loop.truss)}
                >
                  <Row name={t("sys.flow")}>
                    <Num value={flow.value.toFixed(1)} unit={flow.unit} />
                  </Row>
                  <Row name={t("sys.pressure")}>
                    <Num value={press.value.toFixed(1)} unit={press.unit} />
                  </Row>
                  <Row name={t("sys.radiatorOut")}>{temp(loop.rad)}</Row>
                  <Row name={t("sys.radiatorJoint")} detail={`${loop.angle.toFixed(1)}°`}>
                    <StatePill state={decodeJointMode(loop.mode)} />
                  </Row>
                </Tile>
              );
            })}
          </div>
          <p className="nx-footnote">{t("sys.thermalNote")}</p>
        </>
      )}
    </SystemCard>
  );
}

function Coolant({ name, hint, percent }: { name: string; hint: string; percent: number }) {
  const { t } = useLocale();
  const explain = useHint(hint, name);
  const pct = Math.max(0, Math.min(100, percent));
  const tone = coolantTone(pct);
  const word = tone === "bad" ? t("sys.toneBad") : tone === "warn" ? t("sys.toneWarn") : null;
  return (
    <div className="nx-kv">
      <span className="nx-kv-name">
        {name}
        {explain.button}
      </span>
      <span className="nx-kv-value">
        <Num value={percent.toFixed(1)} unit="%" />
        {word && <span className="nx-sr"> ({word})</span>}
      </span>
      {explain.panel}
      <Bar percent={pct} tone={tone} />
    </div>
  );
}
