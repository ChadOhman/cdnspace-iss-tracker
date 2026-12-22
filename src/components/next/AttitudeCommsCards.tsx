"use client";

import Sparkline from "@/components/shared/Sparkline";
import { useLocale } from "@/context/LocaleContext";
import { useUnits } from "@/context/UnitsContext";
import type { ISSTelemetry } from "@/lib/types";
import { isSourceMissing, judgeGnc } from "@/lib/telemetry/status-codes";
import { momentumPercent, momentumTone } from "@/lib/systems-summary";
import { Bar, Num, OnOff, Row, StatePill, SystemCard, Tile, TONE_WORD } from "./SystemsParts";

// ─── Attitude ────────────────────────────────────────────────────────────────

/** Where a guidance input comes from. Having none is worth noticing; a named source is not judged. */
function Source({ value }: { value: string }) {
  if (isSourceMissing(value)) return <StatePill state={{ label: value, tone: "warn" }} />;
  return <>{value || "—"}</>;
}

export function AttitudeCard({ telemetry }: { telemetry: ISSTelemetry | null }) {
  const { t } = useLocale();
  const { temperature } = useUnits();

  return (
    <SystemCard id="nx-attitude" title={t("sys.attitude")} sub={t("sys.attitudeSub")} ready={telemetry !== null}>
      {telemetry && (
        <>
          {telemetry.attitude.stationAlarm !== 0 && (
            <p className="nx-alarm" role="alert">
              {t("sys.attitudeAlarm")} <span className="nx-mono">({t("sys.code")} {telemetry.attitude.stationAlarm})</span>
            </p>
          )}
          {telemetry.attitude.gyroAlarm !== 0 && (
            <p className="nx-alarm" role="alert">
              {t("sys.gyroAlarm")} <span className="nx-mono">({t("sys.code")} {telemetry.attitude.gyroAlarm})</span>
            </p>
          )}

          <div className="nx-sysgrid">
            <Tile title={t("sys.orientation")} note={t("sys.orientationNote")}>
              {(
                [
                  ["sys.roll", telemetry.attitude.roll, telemetry.attitude.rollRateErr],
                  ["sys.pitch", telemetry.attitude.pitch, telemetry.attitude.pitchRateErr],
                  ["sys.yaw", telemetry.attitude.yaw, telemetry.attitude.yawRateErr],
                ] as const
              ).map(([key, angle, rateErr]) => (
                <Row key={key} name={t(key)} detail={`${t("sys.rateError")} ${rateErr.toFixed(4)} °/s`}>
                  <Num value={`${angle.toFixed(2)}°`} />
                </Row>
              ))}
            </Tile>

            <Tile title={t("sys.guidance")}>
              <Row name={t("sys.controlMode")}>
                <StatePill state={judgeGnc(telemetry.attitude.gncMode)} />
              </Row>
              <Row name={t("sys.stationMode")}>
                <StatePill state={judgeGnc(telemetry.attitude.stationMode)} />
              </Row>
              <Row name={t("sys.controlType")}>
                <StatePill state={judgeGnc(telemetry.attitude.controlType)} />
              </Row>
              <Row name={t("sys.refFrame")}>{telemetry.attitude.refFrame || "—"}</Row>
              <Row name={t("sys.navSource")}>
                <Source value={telemetry.attitude.navSource} />
              </Row>
              <Row name={t("sys.rateSource")}>
                <Source value={telemetry.attitude.rateSource} />
              </Row>
              <Row name={t("sys.positionSource")}>
                <Source value={telemetry.attitude.stateVectorSource} />
              </Row>
              <Row name={t("sys.maneuver")}>
                <StatePill
                  state={
                    telemetry.attitude.maneuverInProgress
                      ? { label: t("sys.inProgress"), tone: "info" }
                      : { label: t("sys.no"), tone: "none" }
                  }
                />
              </Row>
              <Row name={t("sys.desaturation")}>
                <StatePill
                  state={
                    telemetry.attitude.desatInhibited
                      ? { label: t("sys.inhibited"), tone: "info" }
                      : { label: t("sys.allowed"), tone: "none" }
                  }
                />
              </Row>
            </Tile>

            <Momentum telemetry={telemetry} />

            <Tile
              title={t("sys.gyrosTitle")}
              note={`${telemetry.attitude.cmgsOnline}/4 ${t("sys.gyros")}`}
            >
              {telemetry.cmgs.map((cmg, i) => {
                const motor = temperature(cmg.spinMotorTemp);
                const resolver = temperature(cmg.hallResolverTemp);
                return (
                  <div key={i} className="nx-kv">
                    <span className="nx-kv-name">
                      {t("sys.gyro")} {i + 1}
                    </span>
                    <span className="nx-kv-value">
                      <OnOff on={cmg.on} />
                    </span>
                    <span className="nx-kv-detail nx-mono">
                      {cmg.spinRate.toFixed(0)} rpm · {cmg.vibration.toFixed(3)} g · {cmg.wheelCurrent.toFixed(2)} A
                    </span>
                    <span className="nx-kv-detail nx-mono">
                      {t("sys.motor")} {motor.value.toFixed(1)} {motor.unit} · {t("sys.resolver")}{" "}
                      {resolver.value.toFixed(1)} {resolver.unit}
                    </span>
                  </div>
                );
              })}
            </Tile>
          </div>
        </>
      )}
    </SystemCard>
  );
}

function Momentum({ telemetry }: { telemetry: ISSTelemetry }) {
  const { t } = useLocale();
  const a = telemetry.attitude;
  const percent = momentumPercent(telemetry);
  const tone = momentumTone(percent);
  const word = TONE_WORD[tone];
  return (
    <Tile title={t("sys.momentum")} note={t("sys.momentumNote")}>
      <div className="nx-kv">
        <span className="nx-kv-name">{t("sys.momentumUsed")}</span>
        <span className="nx-kv-value">
          <Num value={percent.toFixed(1)} unit="%" />
          {word && <span className="nx-sr"> ({t(word)})</span>}
        </span>
        <Bar percent={percent} tone={tone} />
        <span className="nx-kv-detail nx-mono">
          {a.momentumSaturation.toFixed(0)} / {a.momentumCapacity > 0 ? a.momentumCapacity.toFixed(0) : "—"} Nms
        </span>
      </div>
      <div className="nx-kv">
        <span className="nx-kv-name">{t("sys.last24h")}</span>
        <span className="nx-kv-value">
          <Sparkline metric="momentum_percent" hours={24} color="#9fb0c3" width={120} height={18} />
        </span>
      </div>
      <Row name={t("sys.torque")} detail={t("sys.torqueNote")}>
        <span className="nx-mono">
          {a.cmdTorqueRoll.toFixed(1)} · {a.cmdTorquePitch.toFixed(1)} · {a.cmdTorqueYaw.toFixed(1)}
          <small className="nx-unit"> Nm</small>
        </span>
      </Row>
    </Tile>
  );
}

// ─── Communications ──────────────────────────────────────────────────────────

export function CommsCard({ telemetry }: { telemetry: ISSTelemetry | null }) {
  const { t } = useLocale();

  return (
    <SystemCard id="nx-comms" title={t("sys.commsLong")} sub={t("sys.commsSub")} ready={telemetry !== null}>
      {telemetry && (
        <div className="nx-sysgrid">
          <Tile title={t("sys.sBand")} note={t("sys.sBandNote")}>
            <Row
              name={`${t("sys.antenna")} 1`}
              hint={t("sys.antenna1Hint")}
              detail={`${t("sys.onTruss").replace("{name}", "S1")} · ${t("sys.azimuth")} ${telemetry.comms.sband1Azimuth.toFixed(1)}° · ${t("sys.elevation")} ${telemetry.comms.sband1Elevation.toFixed(1)}°`}
            >
              <OnOff on={telemetry.comms.sband1On} />
            </Row>
            <Row
              name={`${t("sys.antenna")} 2`}
              hint={t("sys.antenna2Hint")}
              detail={`${t("sys.onTruss").replace("{name}", "P1")} · ${t("sys.azimuth")} ${telemetry.comms.sband2Azimuth.toFixed(1)}° · ${t("sys.elevation")} ${telemetry.comms.sband2Elevation.toFixed(1)}°`}
            >
              <OnOff on={telemetry.comms.sband2On} />
            </Row>
            <Row name={t("sys.activeString")}>
              <span className="nx-mono">{telemetry.comms.activeSband.trim() || "—"}</span>
            </Row>
          </Tile>

          <Tile title={t("sys.kuBand")} note={t("sys.kuBandNote")} hint={t("sys.kuBandHint")}>
            <Row name={t("sys.transmit")}>
              <OnOff on={telemetry.comms.kuTransmitOn} />
            </Row>
            <Row name={t("sys.elevation")}>
              <Num value={`${telemetry.comms.kuElevation.toFixed(1)}°`} />
            </Row>
            <Row name={t("sys.crossElevation")}>
              <Num value={`${telemetry.comms.kuCrossElevation.toFixed(1)}°`} />
            </Row>
          </Tile>

          <Tile title={t("sys.videoDownlink")} note={t("sys.videoDownlinkNote")}>
            {(
              [
                [telemetry.comms.videoChannel1, telemetry.comms.videoSource1],
                [telemetry.comms.videoChannel2, telemetry.comms.videoSource2],
                [telemetry.comms.videoChannel3, telemetry.comms.videoSource3],
                [telemetry.comms.videoChannel4, telemetry.comms.videoSource4],
              ] as const
            ).map(([active, source], i) => (
              <Row
                key={i}
                name={`${t("sys.channel")} ${i + 1}`}
                detail={active && source && source !== "—" ? `${t("sys.camera")}: ${source}` : undefined}
              >
                <OnOff on={active} onLabel={t("sys.live")} offLabel={t("sys.idle")} />
              </Row>
            ))}
          </Tile>

          <Tile title={t("sys.voiceRadio")}>
            <Row name={`${t("sys.uhf")} 1`}>
              <OnOff on={isOn(telemetry.comms.uhf1Power)} />
            </Row>
            <Row name={`${t("sys.uhf")} 2`}>
              <OnOff on={isOn(telemetry.comms.uhf2Power)} />
            </Row>
            <Row name={`${t("sys.audioController")} 1`} hint={t("sys.audioControllerHint")}>
              <OnOff on={telemetry.comms.iac1 === "active"} onLabel={t("sys.active")} offLabel={t("sys.backup")} />
            </Row>
            <Row name={`${t("sys.audioController")} 2`} hint={t("sys.audioControllerHint")}>
              <OnOff on={telemetry.comms.iac2 === "active"} onLabel={t("sys.active")} offLabel={t("sys.backup")} />
            </Row>
            <Row name={t("sys.frameSync")} hint={t("sys.frameSyncHint")}>
              <OnOff
                on={telemetry.comms.frameSyncLock}
                onLabel={t("sys.locked")}
                offLabel={t("sys.unlocked")}
                offTone="warn"
              />
            </Row>
            <span className="nx-sub nx-tile-note">{t("sys.voiceRadioNote")}</span>
          </Tile>
        </div>
      )}
    </SystemCard>
  );
}

/** UHF power is an enumeration: anything other than empty or 0 means powered. */
function isOn(raw: string): boolean {
  const value = (raw ?? "").trim();
  return value !== "" && value !== "0";
}
