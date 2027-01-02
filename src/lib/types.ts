/**
 * Core TypeScript interfaces for the ISS Tracker application.
 */

// ─── Orbital & Telemetry ────────────────────────────────────────────────────

export interface OrbitalState {
  /** Unix timestamp (ms) of this position fix */
  timestamp: number;
  /** Latitude in decimal degrees */
  lat: number;
  /** Longitude in decimal degrees */
  lon: number;
  /** Altitude above sea level in km */
  altitude: number;
  /** Orbital velocity in km/s */
  velocity: number;
  /** Ground speed in km/h */
  speedKmH: number;
  /** Orbital period in minutes */
  period: number;
  /** Orbital inclination in degrees */
  inclination: number;
  /** Orbital eccentricity (dimensionless) */
  eccentricity: number;
  /** Apoapsis altitude in km */
  apoapsis: number;
  /** Periapsis altitude in km */
  periapsis: number;
  /** Revolution (orbit) number since launch; 0 when it cannot be determined */
  revolutionNumber: number;
  /** Whether the ISS is currently illuminated by the Sun */
  isInSunlight: boolean;
  /** Seconds until next orbital sunrise (null if currently in sunlight) */
  sunriseIn: number | null;
  /** Seconds until next orbital sunset (null if currently in shadow) */
  sunsetIn: number | null;
  /**
   * Beta angle in degrees — the angle between the ISS orbital plane and the
   * Sun-Earth vector.  Ranges roughly -75° to +75° for the ISS.
   * Positive values mean the Sun is north of the orbital plane.
   */
  betaAngle: number;
}

export interface LightstreamerChannel {
  /** Raw string value from Lightstreamer */
  value: string;
  /** Channel status string (e.g. "OK", "STALE") */
  status: string;
  /** Unix timestamp (ms) of the last update */
  timestamp: number;
}

export interface ISSTelemetry {
  /** Unix timestamp (ms) of this telemetry snapshot */
  timestamp: number;

  // ── Power ──────────────────────────────────────────────────────────────────
  /** Total electrical power generation in kW */
  powerKw: number;
  /** Per-array voltage, current, BGA angles */
  solarArrays: {
    p4: { voltage2B: number; current2B: number; voltage4B: number; current4B: number; bgaRotation: number; bgaIncidence: number };
    p6: { voltage2B: number; current2B: number; voltage4B: number; current4B: number; bgaRotation: number; bgaIncidence: number };
    s4: { voltage2A: number; current2A: number; voltage4A: number; current4A: number; bgaRotation: number; bgaIncidence: number };
    s6: { voltage2A: number; current2A: number; voltage4A: number; current4A: number; bgaRotation: number; bgaIncidence: number };
    /** Port SARJ angle (degrees) */
    portSarj: number;
    /** Starboard SARJ angle (degrees) */
    starboardSarj: number;
    /** Port SARJ software mode (raw enum value) */
    portSarjMode: string;
    /** Starboard SARJ software mode (raw enum value) */
    starboardSarjMode: string;
  };

  // ── Thermal ────────────────────────────────────────────────────────────────
  /** Average cabin temperature in °C (derived) */
  temperatureC: number;
  /** Per-module temperatures and CCAA statuses */
  moduleTemps: {
    node1Cabin: number;
    node2Cabin: number; node2Avionics: number; node2MtlCoolant: number; node2LtlCoolant: number; node2Ccaa: string;
    node3Cabin: number; node3Avionics: number; node3MtlCoolant: number; node3LtlCoolant: number; node3Ccaa: string;
    uslabCabin: number; uslabAvionics: number; uslabCabinAir: number; uslabCcaa1: string; uslabCcaa2: string;
    /** Destiny ITCS Low Temperature Loop coolant fill (%) */
    destinyLtlPercent: number;
    /** Destiny ITCS Medium Temperature Loop coolant fill (%) */
    destinyMtlPercent: number;
  };
  /** External thermal control system data */
  externalThermal: {
    loopAFlow: number; loopAPressure: number; loopARadiatorTemp: number;
    loopBFlow: number; loopBPressure: number; loopBRadiatorTemp: number;
    /** Starboard TRRJ angle (degrees) */
    trrjStarboard: number;
    /** Port TRRJ angle (degrees) */
    trrjPort: number;
    /** TRRJ Loop A software mode (raw enum value) */
    trrjLoopAMode: string;
    /** TRRJ Loop B software mode (raw enum value) */
    trrjLoopBMode: string;
  };

  // ── Atmosphere / ECLSS ─────────────────────────────────────────────────────
  /** Cabin pressure in psi */
  pressurePsi: number;
  /** Oxygen concentration in percent */
  oxygenPercent: number;
  /** CO₂ concentration in percent */
  co2Percent: number;
  /** ECLSS subsystem data */
  eclss: {
    /** Node 3 O₂ partial pressure (mmHg) */
    o2Mmhg: number;
    /** Node 3 N₂ partial pressure (mmHg) */
    n2Mmhg: number;
    /** Node 3 CO₂ partial pressure (mmHg) */
    co2Mmhg: number;
    /** Total cabin pressure (mmHg), derived from partials */
    totalMmhg: number;
    /** Total cabin pressure (kPa), derived from partials */
    totalKpa: number;
    /** Destiny O₂ partial pressure (mmHg) */
    uslabO2Mmhg: number;
    /** Destiny N₂ partial pressure (mmHg) */
    uslabN2Mmhg: number;
    /** Destiny CO₂ partial pressure (mmHg) */
    uslabCo2Mmhg: number;
    /** Clean water tank fill (%) */
    cleanWaterPercent: number;
    /** Waste water tank fill (%) */
    wasteWaterPercent: number;
    /** Urine tank fill (%) */
    urinePercent: number;
    /** Urine Processing Assembly status */
    upaStatus: string;
    /** Water Processing Assembly status */
    wpaStatus: string;
    /** O₂ Generation System H₂ dome status */
    ogsStatus: string;
    /** O₂ generation rate (mg/sec) */
    o2GenRate: number;
  };

  // ── Attitude / CMG ─────────────────────────────────────────────────────────
  /** Human-readable attitude control mode (derived) */
  attitudeMode: string;
  /** Detailed GNC and attitude data */
  attitude: {
    gncMode: string;
    navSource: string;
    controlType: string;
    refFrame: string;
    stationMode: string;
    quaternion: { w: number; x: number; y: number; z: number };
    roll: number; pitch: number; yaw: number;
    rollRateErr: number; pitchRateErr: number; yawRateErr: number;
    cmdTorqueRoll: number; cmdTorquePitch: number; cmdTorqueYaw: number;
    /** Active CMG momentum in Nms (raw value) */
    momentumSaturation: number;
    /** CMG momentum as percentage of capacity (direct from NASA USLAB000010) */
    momentumPercent: number;
    /** Active CMG momentum capacity in Nms (USLAB000038) */
    momentumCapacity: number;
    /** True if desaturation is inhibited (USLAB000011 = 1) */
    desatInhibited: boolean;
    /** True if an attitude maneuver is in progress (USLAB000081 = 1) */
    maneuverInProgress: boolean;
    /** Solar beta angle in degrees (direct from NASA USLAB000040) */
    betaAngle: number;
    /** ISS total mass in kg (USLAB000039) */
    issMassKg: number;
    stationAlarm: number;
    gyroAlarm: number;
    gps1Status: string;
    gps2Status: string;
    /** Number of CMGs currently online 0–4 (USLAB000005) */
    cmgsOnline: number;
    /** US rate source: None/RGA1/RGA2/Russian (USLAB000014) */
    rateSource: string;
    /** US state vector source (USLAB000015) */
    stateVectorSource: string;
  };
  /** Per-CMG health data (index 0–3 = CMG 1–4) */
  cmgs: Array<{
    on: boolean;
    spinRate: number;
    vibration: number;
    wheelCurrent: number;
    spinMotorTemp: number;
    hallResolverTemp: number;
  }>;

  // ── Airlock / EVA ──────────────────────────────────────────────────────────
  /** Airlock and EMU data */
  airlock: {
    /** Crewlock (airlock inner chamber) pressure in mmHg */
    crewLockPressureMmhg: number;
    /** Equipment lock (airlock outer chamber) pressure in mmHg */
    equipLockPressureMmhg: number;
    /** Hi-pressure O₂ tank pressure (psi) */
    o2HighTank: number;
    /** Lo-pressure O₂ tank pressure (psi) */
    o2LowTank: number;
    /** N₂ tank pressure (psi) */
    n2Tank: number;
    /** Depress pump voltage status (raw enum) */
    crewLockPump: string;
    /** Hi-P O₂ supply valve position: 0=CLOSED, 1=OPEN, 2=IN-TRANSIT, 3=FAILED */
    hiO2ValvePosition: string;
    /** Lo-P O₂ supply valve position */
    loO2ValvePosition: string;
    /** N₂ supply valve position */
    n2ValvePosition: string;
    /** Airlock A/C state (raw enum) */
    acState: string;
    emu1O2Pressure: number; emu1O2Current: number;
    emu2O2Pressure: number; emu2O2Current: number;
    emu3O2Pressure: number; emu3O2Current: number;
    /** EMU 1 secondary O₂ supply pressure (psi) */
    emu1SecO2Pressure: number;
    /** EMU 1 secondary O₂ supply current (A) */
    emu1SecO2Current: number;
    /** EMU 2 secondary O₂ supply pressure (psi) */
    emu2SecO2Pressure: number;
    /** EMU 2 secondary O₂ supply current (A) */
    emu2SecO2Current: number;
  };

  /** Communications systems (S-Band, Ku-Band SGANT) */
  comms: {
    /** S-Band RFG 1 (S1 truss) azimuth gimbal position (deg) */
    sband1Azimuth: number;
    /** S-Band RFG 1 elevation gimbal position (deg) */
    sband1Elevation: number;
    /** S-Band RFG 1 power state (0=off, 1=on) */
    sband1On: boolean;
    /** S-Band RFG 2 (P1 truss) azimuth gimbal position (deg) */
    sband2Azimuth: number;
    /** S-Band RFG 2 elevation gimbal position (deg) */
    sband2Elevation: number;
    /** S-Band RFG 2 power state */
    sband2On: boolean;
    /** Active S-Band string identifier */
    activeSband: string;
    /** Ku-Band SGANT Transmit state (0=reset, 1=normal) */
    kuTransmitOn: boolean;
    /** Ku-Band SGANT elevation position (deg) */
    kuElevation: number;
    /** Ku-Band SGANT cross-elevation position (deg) */
    kuCrossElevation: number;
    /** UHF 1 power state (raw enum from USLAB000099) */
    uhf1Power: string;
    /** UHF 2 power state (raw enum from USLAB000100) */
    uhf2Power: string;
    /** Ku-Band video downlink channel 1 active */
    videoChannel1: boolean;
    /** Ku-Band video downlink channel 2 active */
    videoChannel2: boolean;
    /** Ku-Band video downlink channel 3 active */
    videoChannel3: boolean;
    /** Ku-Band video downlink channel 4 active */
    videoChannel4: boolean;
    /** Human-readable camera source routed to downlink 1 (from USLAB000095) */
    videoSource1: string;
    videoSource2: string;
    videoSource3: string;
    videoSource4: string;
    /** Internal Audio Controller 1 state: "active" | "backup" (USLAB000093) */
    iac1: string;
    /** Internal Audio Controller 2 state (USLAB000094) */
    iac2: string;
    /** Space-to-Space radio frame sync lock (USLAB000101) */
    frameSyncLock: boolean;
  };

  /** Destiny lab vacuum systems + command/clock state */
  lab: {
    /** Vacuum Resource System valve position (raw enum) */
    vrsValvePosition: string;
    /** Vacuum Exhaust System valve position (raw enum) */
    vesValvePosition: string;
    /** NASA's GNC J2000 propagated state vector (ground truth for SGP4 comparison) */
    gncStateVector: {
      /** Position X in km (USLAB000032) */
      xKm: number;
      /** Position Y in km (USLAB000033) */
      yKm: number;
      /** Position Z in km (USLAB000034) */
      zKm: number;
      /** Velocity X in m/s (USLAB000035) */
      vxMs: number;
      /** Velocity Y in m/s (USLAB000036) */
      vyMs: number;
      /** Velocity Z in m/s (USLAB000037) */
      vzMs: number;
    };
    /** Standard commands received by C&C computer (USLAB000082) */
    stdCmdCount: number;
    /** Data-load commands received by C&C computer (USLAB000083) */
    dataLoadCmdCount: number;
    /** C&C MDM onboard time (course, string form like "2026.099T12:34:56") */
    onboardTimeCourse: string;
    /** C&C MDM onboard time (fine fractional seconds) */
    onboardTimeFine: number;
    /** Number of laptops connected to the primary C&C MDM (USLAB000087) */
    laptopsConnected: number;
  };

  /** System health — MDM on/off status etc. */
  systems: {
    mdms: Array<{
      /** Channel ID (e.g. "USLAB000066") */
      id: string;
      /** Short human label (e.g. "C&C MDM 1") */
      label: string;
      /** Group: "cnc" | "icz" | "payload" | "gnc" | "pmcu" | "lab" | "node" | "airlock" | "truss" | "pvcu" */
      group: string;
      /** Status code (0=Off-Ok/Nominal, 1=Not-Off Ok, 3=Failed for most MDMs; 0/1 for PVCU) */
      status: number;
      /** Whether this uses PVCU semantics (0=Not Enabled, 1=Enabled) instead of MDM */
      pvcu: boolean;
    }>;
  };

  /** EMU (EVA suit) battery charger assemblies — only populated when an EVA is active */
  emuBatteries: {
    /** True if NASA is publishing BCA data (i.e., EVA prep/in progress) */
    active: boolean;
    /** Per-BCA data, indices 0–3 = BCA 1–4 */
    bcas: Array<{
      voltage: number;
      current: number;
      overallStatus: number;
      /** Status for the 6 charge channels in this BCA (0–17, see README) */
      channels: number[];
    }>;
  };

  /** Canadarm2 (SSRMS) and Mobile Transporter */
  robotics: {
    ssrms: {
      /** SSRMS base location (raw enum: 1=Lab, 2=Node3, 4=Node2, 7=MBS PDGF1, etc.) */
      baseLocation: string;
      /** Which LEE is operating base (0=LEE A, 5=LEE B) */
      operatingBase: string;
      /** Shoulder Roll joint angle (deg) */
      shoulderRoll: number;
      /** Shoulder Yaw joint angle (deg) */
      shoulderYaw: number;
      /** Shoulder Pitch joint angle (deg) */
      shoulderPitch: number;
      /** Elbow Pitch joint angle (deg) */
      elbowPitch: number;
      /** Wrist Pitch joint angle (deg) */
      wristPitch: number;
      /** Wrist Yaw joint angle (deg) */
      wristYaw: number;
      /** Wrist Roll joint angle (deg) */
      wristRoll: number;
      /** Tip LEE payload status (0=Released, 1=Captive, 2=Captured) */
      tipLeeStatus: string;
    };
    /** Mobile Transporter position (cm from rail origin) */
    mtPosition: number;
  };

  /** Raw Lightstreamer channel values keyed by channel name */
  channels: Record<string, LightstreamerChannel>;
}

// ─── Space Weather ───────────────────────────────────────────────────────────

export type RadiationRisk = "low" | "moderate" | "high" | "severe";

export interface SolarActivity {
  /** Unix timestamp (ms) of this reading */
  timestamp: number;
  /** Kp geomagnetic index (0–9) */
  kpIndex: number;
  /** Human-readable Kp label */
  kpLabel: string;
  /** X-ray flux in W/m² */
  xrayFlux: number;
  /** GOES X-ray class (e.g. "B1.2", "M5.3") */
  xrayClass: string;
  /** Proton flux at ≥1 MeV (pfu) */
  protonFlux1MeV: number;
  /** Proton flux at ≥10 MeV (pfu) */
  protonFlux10MeV: number;
  /** Proton flux at ≥100 MeV (pfu) */
  protonFlux100MeV: number;
  /** Derived radiation risk level for crew */
  radiationRisk: RadiationRisk;
}

// ─── ISS Events ──────────────────────────────────────────────────────────────

export type EventType =
  | "eva"
  | "docking"
  | "undocking"
  | "berthing"
  | "reboost"
  | "maneuver";

export type EventStatus = "scheduled" | "active" | "completed" | "cancelled";

export interface ISSEvent {
  /** Unique event identifier */
  id: string;
  /** Category of the event */
  type: EventType;
  /** Short human-readable title */
  title: string;
  /** Detailed description */
  description: string;
  /** Current lifecycle status */
  status: EventStatus;
  /** Scheduled start time as Unix timestamp (ms) */
  scheduledStart: number;
  /** Scheduled end time as Unix timestamp (ms) */
  scheduledEnd: number;
  /** Actual start time, or null if not yet begun */
  actualStart: number | null;
  /** Actual end time, or null if not yet finished */
  actualEnd: number | null;
  /** Arbitrary key/value metadata */
  metadata: Record<string, string>;
}

// ─── Crew & Timeline ─────────────────────────────────────────────────────────

export type ActivityType =
  | "sleep"
  | "science"
  | "exercise"
  | "meal"
  | "eva"
  | "maneuver"
  | "dpc"
  | "off-duty"
  | "other";

export interface TimelineActivity {
  /** Activity name */
  name: string;
  /** Category of activity */
  type: ActivityType;
  /** Start time as Unix timestamp (ms) */
  startTime: number;
  /** End time as Unix timestamp (ms) */
  endTime: number;
  /** Optional free-text notes */
  notes?: string;
}

export interface CrewMember {
  /** Full name of the crew member */
  name: string;
  /** Job role or title on the ISS */
  role: string;
  /** Space agency (e.g. "NASA", "ESA", "Roscosmos") */
  agency: string;
  /** Nationality */
  nationality: string;
  /** Expedition number */
  expedition: number;
  /** Optional biographical text */
  bio?: string;
  /** Optional URL to a portrait photo */
  photo?: string;
  /** Spacecraft used to reach the ISS (e.g. "Crew Dragon", "Soyuz MS-28") */
  spacecraft?: string;
}

// ─── Docking Ports ──────────────────────────────────────────────────────────

export interface DockedSpacecraft {
  name: string;
  port: string;
  type: "Crew" | "Cargo";
  operator: string;
  dockedAt: number;
  crew: string[] | null;
  image?: string;
  patch?: string;
  flagCode: string;
  /**
   * When the upstream feed (Corquaid ISS API) last changed, from its
   * Last-Modified header. Null/absent if unknown. The feed is maintained by
   * hand, so this tells readers how fresh the port data is.
   */
  feedUpdatedAt?: number | null;
  /**
   * Present when `port` comes from a manual admin correction rather than the
   * feed. `feedPort` is what the feed still reports; the override stops
   * applying as soon as the feed reports anything else.
   */
  portOverride?: {
    feedPort: string;
    note: string | null;
    updatedAt: number;
  };
}

// ─── Telemetry Feed Status ───────────────────────────────────────────────────

/**
 * Whether NASA's ISSLIVE telemetry is actually arriving. Drives the alert bar.
 * Orbit/position never depend on it (computed locally from TLEs via SGP4).
 */
export interface TelemetryStatus {
  /** True when no update has been received for TELEMETRY_STALE_MS (or none since boot). */
  stale: boolean;
  /** When we last received any update (ms), or null if none since server start. */
  lastUpdateAt: number | null;
  /** Optional admin note, only present while stale; cleared automatically on recovery. */
  note: string | null;
}

// ─── Pass Predictions ────────────────────────────────────────────────────────

export type PassQuality = "bright" | "good" | "fair" | "poor";

/** How dark the observer's sky is: the Sun more than 6° down, 0–6° down, or up. */
export type PassSky = "dark" | "twilight" | "daylight";

/**
 * Whether a pass can be seen without a telescope.
 *   visible  - dark sky and the station is sunlit for at least part of it
 *   twilight - the station is sunlit, but the sky is not fully dark yet
 *   daylight - the Sun is up where the observer is
 *   shadow   - the station is in Earth's shadow for all of it
 */
export type PassVisibility = "visible" | "twilight" | "daylight" | "shadow";

export interface PassPrediction {
  /** Rise time as Unix timestamp (ms) */
  riseTime: number;
  /** Azimuth at rise in degrees (0–360) */
  riseAzimuth: number;
  /** Time of maximum elevation as Unix timestamp (ms) */
  maxTime: number;
  /** Maximum elevation angle in degrees */
  maxElevation: number;
  /** Set time as Unix timestamp (ms) */
  setTime: number;
  /** Azimuth at set in degrees (0–360) */
  setAzimuth: number;
  /** Estimated visual magnitude (lower = brighter) */
  magnitude: number;
  /**
   * Human-readable pass quality, from peak elevation and estimated magnitude.
   * It does not say whether the pass can be seen: `visibility` does.
   */
  quality: PassQuality;
  /** Whether the pass can be seen by eye: it takes a dark sky and a sunlit station. */
  visibility: PassVisibility;
}

/** One moment of a pass, as seen from the observer. */
export interface PassSample {
  /** Unix timestamp (ms) */
  t: number;
  /** Azimuth in degrees (0–360, clockwise from north) */
  az: number;
  /** Elevation above the horizon in degrees */
  el: number;
  /** Distance from the observer in km */
  rangeKm: number;
  /** True while the station is in sunlight. In Earth's shadow it reflects nothing. */
  sunlit: boolean;
}

/** One pass in full: its path across the sky, and what lights it. */
export interface PassDetail {
  /** The path from horizon to horizon, one sample every `stepSeconds`. */
  samples: PassSample[];
  stepSeconds: number;
  /** The elevation a pass must reach to be listed, in degrees. */
  minElevation: number;
  /** First sample at or above `minElevation`. */
  start: PassSample;
  /** The highest sample. */
  peak: PassSample;
  /** Last sample at or above `minElevation`. */
  end: PassSample;
  /** Where the station goes into Earth's shadow during the pass, if it does. */
  shadowEntry: PassSample | null;
  /** Where the station comes out of Earth's shadow during the pass, if it does. */
  shadowExit: PassSample | null;
  /** The Sun's elevation at the observer at the peak, in degrees. */
  sunElevation: number;
  sky: PassSky;
  visibility: PassVisibility;
  /** Epoch of the orbital elements the pass was computed from, Unix ms. */
  tleEpoch: number;
}

// ─── SSE & Playback ──────────────────────────────────────────────────────────

export interface SsePayload {
  /** Current orbital state */
  orbital: OrbitalState;
  /** Latest telemetry snapshot, or null if unavailable */
  telemetry: ISSTelemetry | null;
  /** Latest solar activity, or null if unavailable */
  solar: SolarActivity | null;
  /** Currently active ISS event, or null if none */
  activeEvent: ISSEvent | null;
  /** Number of connected SSE clients */
  visitorCount: number;
}

/**
 * Playback speed multiplier for the timeline replay feature.
 * 0 = paused; 1 = real-time; higher values = fast-forward.
 */
export type PlaybackSpeed = 0 | 1 | 10 | 50 | 100;

export interface Snapshot {
  /** Unix timestamp (ms) when the snapshot was captured */
  timestamp: number;
  /** Orbital state at snapshot time */
  orbital: OrbitalState;
  /** Telemetry at snapshot time, or null */
  telemetry: ISSTelemetry | null;
  /** Solar activity at snapshot time, or null */
  solar: SolarActivity | null;
  /** The event in progress at snapshot time, with its status as of that time, or null */
  activeEvent: ISSEvent | null;
  /** Events still to come at snapshot time, soonest first, as the archive knows them today */
  upcomingEvents: ISSEvent[];
}
