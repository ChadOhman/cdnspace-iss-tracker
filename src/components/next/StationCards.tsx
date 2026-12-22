"use client";

import { useLocale } from "@/context/LocaleContext";
import type { ISSTelemetry } from "@/lib/types";
import {
  decodeArmBase,
  decodeArmEnd,
  decodeArmTip,
  decodeComputer,
  decodeRsAttitudeMode,
  decodeRsDynamicMode,
  decodeRsStationMode,
} from "@/lib/telemetry/status-codes";
import { computerHealth, computersByGroup, russianSegment } from "@/lib/systems-summary";
import { Num, OnOff, Row, StatePill, SystemCard, Tile } from "./SystemsParts";

// ─── Canadarm2 ───────────────────────────────────────────────────────────────

export function RoboticsCard({ telemetry }: { telemetry: ISSTelemetry | null }) {
  const { t } = useLocale();

  return (
    <SystemCard id="nx-robotics" title="Canadarm2" sub={t("sys.roboticsSub")} ready={telemetry !== null}>
      {telemetry && (
        <div className="nx-sysgrid">
          <Tile title={t("sys.arm")}>
            <Row name={t("sys.armBase")}>{decodeArmBase(telemetry.robotics.ssrms.baseLocation)}</Row>
            <Row name={t("sys.armAnchoredEnd")}>{decodeArmEnd(telemetry.robotics.ssrms.operatingBase)}</Row>
            <Row name={t("sys.armFreeEnd")}>
              <StatePill state={decodeArmTip(telemetry.robotics.ssrms.tipLeeStatus)} />
            </Row>
            {telemetry.robotics.mtPosition > 0 && (
              <Row name={t("sys.transporter")} detail={t("sys.transporterNote")}>
                <Num value={telemetry.robotics.mtPosition.toFixed(0)} />
              </Row>
            )}
          </Tile>

          <Tile title={t("sys.joints")} note={t("sys.jointsNote")}>
            {(
              [
                ["sys.shoulderRoll", telemetry.robotics.ssrms.shoulderRoll],
                ["sys.shoulderYaw", telemetry.robotics.ssrms.shoulderYaw],
                ["sys.shoulderPitch", telemetry.robotics.ssrms.shoulderPitch],
                ["sys.elbowPitch", telemetry.robotics.ssrms.elbowPitch],
                ["sys.wristPitch", telemetry.robotics.ssrms.wristPitch],
                ["sys.wristYaw", telemetry.robotics.ssrms.wristYaw],
                ["sys.wristRoll", telemetry.robotics.ssrms.wristRoll],
              ] as const
            ).map(([key, angle]) => (
              <Row key={key} name={t(key)}>
                <Num value={`${angle.toFixed(1)}°`} />
              </Row>
            ))}
          </Tile>
        </div>
      )}
    </SystemCard>
  );
}

// ─── Russian segment ─────────────────────────────────────────────────────────

const PORT_NAME: Record<string, string> = {
  smForward: "sys.portSmForward",
  smAft: "sys.portSmAft",
  smNadir: "sys.portSmNadir",
  fgbNadir: "sys.portFgbNadir",
  smNadirUdm: "sys.portUdm",
  mrm1: "sys.portMrm1",
  mrm2: "sys.portMrm2",
};

export function RussianCard({ telemetry }: { telemetry: ISSTelemetry | null }) {
  const { t } = useLocale();
  const rs = telemetry ? russianSegment(telemetry) : null;
  const yesNo = (value: boolean) => (value ? t("sys.yes") : t("sys.no"));

  return (
    <SystemCard id="nx-russian" title={t("sys.russian")} sub={t("sys.russianSub")} ready={rs !== null}>
      {rs && (
        <div className="nx-sysgrid">
          <Tile title={t("sys.modes")}>
            <Row name={t("sys.stationMode")}>
              <StatePill state={decodeRsStationMode(rs.stationMode)} />
            </Row>
            <Row name={t("sys.attitudeMode")}>
              <StatePill state={decodeRsAttitudeMode(rs.attitudeMode)} />
            </Row>
            <Row name={t("sys.dynamicMode")}>
              <StatePill state={decodeRsDynamicMode(rs.dynamicMode)} />
            </Row>
            <Row name={t("sys.motionControl")}>
              <StatePill
                state={
                  rs.motionMaster
                    ? { label: t("sys.rsLeads"), tone: "info" }
                    : { label: t("sys.rsFollows"), tone: "none" }
                }
              />
            </Row>
            <Row name={t("sys.thrusters")}>
              <StatePill
                state={
                  rs.thrustersTerminated
                    ? { label: t("sys.terminated"), tone: "warn" }
                    : { label: t("sys.ready"), tone: "ok" }
                }
              />
            </Row>
            <Row name={t("sys.freeDriftPrep")}>
              <StatePill state={{ label: yesNo(rs.freeDriftPrep), tone: rs.freeDriftPrep ? "info" : "none" }} />
            </Row>
          </Tile>

          <Tile title={t("sys.dockingPorts")} note={t("sys.dockingPortsNote")}>
            {rs.ports.map((port) => (
              <Row key={port.key} name={t(PORT_NAME[port.key])}>
                <OnOff on={port.docked} onLabel={t("sys.docked")} offLabel={t("sys.empty")} />
              </Row>
            ))}
            <Row name={t("sys.dockingFlag")}>
              <StatePill state={{ label: yesNo(rs.dockingFlag), tone: rs.dockingFlag ? "info" : "none" }} />
            </Row>
            <Row name={t("sys.hooksClosed")}>
              <StatePill state={{ label: yesNo(rs.hooksClosed), tone: "none" }} />
            </Row>
          </Tile>

          <Tile title={t("sys.kurs")} note={t("sys.kursNote")}>
            {!rs.kurs.active ? (
              <span className="nx-sub">{t("sys.kursIdle")}</span>
            ) : (
              <>
                {rs.kurs.failure && (
                  <p className="nx-alarm" role="alert">
                    {t("sys.kursFailure")}
                  </p>
                )}
                <Row name={t("sys.range")}>
                  <Num value={rs.kurs.rangeM.toFixed(0)} unit="m" />
                </Row>
                <Row name={t("sys.rangeRate")}>
                  <Num value={rs.kurs.rangeRateMs.toFixed(2)} unit="m/s" />
                </Row>
                <Row name={`${t("sys.equipmentSet")} 1`}>
                  <OnOff on={rs.kurs.set1} />
                </Row>
                <Row name={`${t("sys.equipmentSet")} 2`}>
                  <OnOff on={rs.kurs.set2} />
                </Row>
                {(
                  [
                    ["sys.kursCapture", rs.kurs.capture],
                    ["sys.kursTarget", rs.kurs.targetAcquired],
                    ["sys.kursFunctional", rs.kurs.functional],
                    ["sys.kursStandby", rs.kurs.standby],
                    ["sys.kursTest", rs.kurs.testMode],
                  ] as const
                ).map(([key, value]) => (
                  <Row key={key} name={t(key)}>
                    <StatePill state={{ label: yesNo(value), tone: value ? "info" : "none" }} />
                  </Row>
                ))}
              </>
            )}
          </Tile>
        </div>
      )}
    </SystemCard>
  );
}

// ─── Computers ───────────────────────────────────────────────────────────────

const GROUP_NAME: Record<string, string> = {
  cnc: "sys.pcCnc",
  gnc: "sys.pcGnc",
  icz: "sys.pcIcz",
  pmcu: "sys.pcPmcu",
  lab: "sys.pcLab",
  node: "sys.pcNode",
  airlock: "sys.pcAirlock",
  truss: "sys.pcTruss",
  pvcu: "sys.pcPvcu",
  payload: "sys.pcPayload",
};

export function ComputersCard({ telemetry }: { telemetry: ISSTelemetry | null }) {
  const { t } = useLocale();

  return (
    <SystemCard id="nx-computers" title={t("sys.computers")} sub={t("sys.computersSub")} ready={telemetry !== null}>
      {telemetry && (
        <>
          <ComputersHeadline telemetry={telemetry} />
          <div className="nx-sysflow">
            {computersByGroup(telemetry).map(({ group, items }) => (
              <Tile key={group} title={GROUP_NAME[group] ? t(GROUP_NAME[group]) : group}>
                {items.map((m) => (
                  <div key={m.id} className="nx-kv" title={`${m.id} · ${t("sys.code")} ${m.status}`}>
                    <span className="nx-kv-name">{m.label}</span>
                    <span className="nx-kv-value">
                      <StatePill state={decodeComputer(m.status, m.pvcu)} />
                    </span>
                  </div>
                ))}
              </Tile>
            ))}
          </div>
          <p className="nx-footnote">{t("sys.computersNote")}</p>
        </>
      )}
    </SystemCard>
  );
}

function ComputersHeadline({ telemetry }: { telemetry: ISSTelemetry }) {
  const { t } = useLocale();
  const health = computerHealth(telemetry);
  return (
    <p className="nx-headline">
      <span className="nx-headline-value nx-mono">
        {health.ok}/{health.total}
      </span>
      <span className="nx-sub">
        {t("sys.computersOk")}
        {health.flagged > 0 ? ` · ${health.flagged} ${t("sys.flaggedWord")}` : ""}
        {health.failed > 0 ? ` · ${health.failed} ${t("sys.failedWord")}` : ""}
      </span>
    </p>
  );
}
