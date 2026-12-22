/**
 * MySQL database layer for the ISS Tracker application.
 * Uses mysql2/promise with a lazy singleton connection pool.
 */

import mysql, { Pool, RowDataPacket } from "mysql2/promise";
import { eventAsOf, secondsToSunlightChange } from "@/lib/replay-view";
import type {
  OrbitalState,
  SolarActivity,
  ISSEvent,
  Snapshot,
  LightstreamerChannel,
} from "@/lib/types";

// ─── Connection Pool ─────────────────────────────────────────────────────────

let pool: Pool | null = null;

export function getPool(): Pool {
  if (!pool) {
    const url =
      process.env.MYSQL_URL ?? "mysql://root@localhost:3306/iss_tracker";

    // mysql2 supports URI strings directly in createPool
    // but some versions need it parsed. Try URI first, fall back to parsed.
    try {
      const parsed = new URL(url);
      pool = mysql.createPool({
        host: parsed.hostname,
        port: parseInt(parsed.port || "3306", 10),
        user: decodeURIComponent(parsed.username),
        password: decodeURIComponent(parsed.password),
        database: parsed.pathname.replace(/^\//, ""),
        connectionLimit: 10,
        timezone: "Z",
        waitForConnections: true,
      });
    } catch {
      // Fallback: pass URI directly
      pool = mysql.createPool({
        uri: url,
        connectionLimit: 10,
        timezone: "Z",
        waitForConnections: true,
      });
    }

    console.log("[db] Pool created for:", url.replace(/\/\/.*@/, "//<credentials>@"));
  }
  return pool;
}

// ─── Schema Initialization ───────────────────────────────────────────────────

/**
 * Idempotent column add. Checks information_schema first so it works on
 * MySQL versions without ADD COLUMN IF NOT EXISTS.
 */
async function addColumnIfMissing(
  table: string,
  column: string,
  definition: string
): Promise<void> {
  const db = getPool();
  const [rows] = await db.execute<RowDataPacket[]>(
    `SELECT COUNT(*) AS c
     FROM information_schema.COLUMNS
     WHERE table_schema = DATABASE()
       AND table_name = ?
       AND column_name = ?`,
    [table, column]
  );
  const exists = Number(rows[0]?.c ?? 0) > 0;
  if (!exists) {
    // Identifiers cannot be parameterized; values here are static constants.
    await db.execute(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    console.log(`[db] Added column ${table}.${column}`);
  }
}

export async function initializeSchema(): Promise<void> {
  const db = getPool();

  await db.execute(`
    CREATE TABLE IF NOT EXISTS orbital_state (
      id                BIGINT AUTO_INCREMENT PRIMARY KEY,
      timestamp         DATETIME(3)  NOT NULL,
      latitude          DOUBLE       NOT NULL,
      longitude         DOUBLE       NOT NULL,
      altitude          DOUBLE       NOT NULL,
      velocity          DOUBLE       NOT NULL,
      speed_kmh         DOUBLE       NOT NULL,
      period_s          DOUBLE,
      inclination       DOUBLE,
      eccentricity      DOUBLE,
      apoapsis          DOUBLE,
      periapsis         DOUBLE,
      revolution_number INT          NOT NULL,
      is_in_sunlight    BOOLEAN      NOT NULL,
      beta_angle        DOUBLE,
      iss_mass_kg       DOUBLE,
      momentum_percent  DOUBLE,
      gnc_delta_r_km    DOUBLE,
      gnc_delta_v_ms    DOUBLE,
      INDEX idx_orbital_timestamp (timestamp)
    )
  `);

  // Migrate existing orbital_state tables that pre-date the new columns.
  // We cannot rely on ADD COLUMN IF NOT EXISTS (MySQL 8.0.29+ only), so we
  // check information_schema first.
  await addColumnIfMissing("orbital_state", "beta_angle", "DOUBLE");
  await addColumnIfMissing("orbital_state", "iss_mass_kg", "DOUBLE");
  await addColumnIfMissing("orbital_state", "momentum_percent", "DOUBLE");
  await addColumnIfMissing("orbital_state", "gnc_delta_r_km", "DOUBLE");
  await addColumnIfMissing("orbital_state", "gnc_delta_v_ms", "DOUBLE");

  await db.execute(`
    CREATE TABLE IF NOT EXISTS tle_history (
      id         BIGINT AUTO_INCREMENT PRIMARY KEY,
      fetched_at DATETIME(3) NOT NULL,
      line1      VARCHAR(80) NOT NULL,
      line2      VARCHAR(80) NOT NULL,
      epoch      DATETIME(3) NOT NULL,
      INDEX idx_tle_fetched_at (fetched_at)
    )
  `);

  await db.execute(`
    CREATE TABLE IF NOT EXISTS space_weather (
      id                  BIGINT AUTO_INCREMENT PRIMARY KEY,
      timestamp           DATETIME(3)  NOT NULL,
      kp_index            DOUBLE       NOT NULL,
      kp_label            VARCHAR(32)  NOT NULL,
      xray_flux           DOUBLE       NOT NULL,
      xray_class          VARCHAR(8)   NOT NULL,
      proton_flux_1mev    DOUBLE       NOT NULL,
      proton_flux_10mev   DOUBLE       NOT NULL,
      proton_flux_100mev  DOUBLE       NOT NULL,
      radiation_risk      VARCHAR(16)  NOT NULL,
      INDEX idx_space_weather_timestamp (timestamp)
    )
  `);

  await db.execute(`
    CREATE TABLE IF NOT EXISTS iss_telemetry (
      id         BIGINT AUTO_INCREMENT PRIMARY KEY,
      timestamp  DATETIME(3)  NOT NULL,
      channel_id VARCHAR(32)  NOT NULL,
      value      VARCHAR(255) NOT NULL,
      status     VARCHAR(32)  NOT NULL,
      INDEX idx_iss_telemetry_ts_channel (timestamp, channel_id)
    )
  `);

  await db.execute(`
    CREATE TABLE IF NOT EXISTS events (
      id               VARCHAR(64)  NOT NULL PRIMARY KEY,
      type             VARCHAR(16)  NOT NULL,
      title            VARCHAR(255) NOT NULL,
      description      TEXT         NOT NULL,
      status           VARCHAR(16)  NOT NULL DEFAULT 'scheduled',
      scheduled_start  DATETIME(3)  NOT NULL,
      scheduled_end    DATETIME(3)  NOT NULL,
      actual_start     DATETIME(3),
      actual_end       DATETIME(3),
      metadata         JSON         NOT NULL,
      INDEX idx_events_status (status),
      INDEX idx_events_scheduled_start (scheduled_start)
    )
  `);

  // Manual corrections to the hand-maintained Corquaid docking feed. feed_port
  // is what the feed reported when the override was set; the override only
  // applies while the feed still reports that port (see applyDockingOverrides).
  await db.execute(`
    CREATE TABLE IF NOT EXISTS docking_overrides (
      vehicle_name VARCHAR(128) NOT NULL PRIMARY KEY,
      port         VARCHAR(64)  NOT NULL,
      feed_port    VARCHAR(64)  NOT NULL,
      note         VARCHAR(255),
      updated_at   DATETIME(3)  NOT NULL
    )
  `);

  // Small key/value store for operator-set site state (e.g. telemetry notice).
  await db.execute(`
    CREATE TABLE IF NOT EXISTS site_settings (
      name       VARCHAR(64) NOT NULL PRIMARY KEY,
      value      TEXT        NOT NULL,
      updated_at DATETIME(3) NOT NULL
    )
  `);

  await db.execute(`
    CREATE TABLE IF NOT EXISTS timeline_activities (
      id         BIGINT AUTO_INCREMENT PRIMARY KEY,
      name       VARCHAR(255) NOT NULL,
      type       VARCHAR(16)  NOT NULL,
      start_time DATETIME(3)  NOT NULL,
      end_time   DATETIME(3)  NOT NULL,
      notes      TEXT,
      INDEX idx_timeline_start_end (start_time, end_time)
    )
  `);

  await db.execute(`
    CREATE TABLE IF NOT EXISTS page_views (
      id    INT    NOT NULL PRIMARY KEY DEFAULT 1,
      count BIGINT NOT NULL DEFAULT 0
    )
  `);

  // Seed the single page_views row if it doesn't exist
  await db.execute(`INSERT IGNORE INTO page_views (id, count) VALUES (1, 0)`);
}

// ─── Row Mappers ─────────────────────────────────────────────────────────────

function rowToOrbitalState(row: RowDataPacket): OrbitalState {
  return {
    timestamp: new Date(row.timestamp as string).getTime(),
    lat: row.latitude as number,
    lon: row.longitude as number,
    altitude: row.altitude as number,
    velocity: row.velocity as number,
    speedKmH: row.speed_kmh as number,
    period: row.period_s != null ? (row.period_s as number) / 60 : 0,
    inclination: row.inclination as number ?? 0,
    eccentricity: row.eccentricity as number ?? 0,
    apoapsis: row.apoapsis as number ?? 0,
    periapsis: row.periapsis as number ?? 0,
    revolutionNumber: row.revolution_number as number,
    isInSunlight: Boolean(row.is_in_sunlight),
    sunriseIn: null,
    sunsetIn: null,
    betaAngle: row.beta_angle as number ?? 0,
  };
}

function rowToSolar(row: RowDataPacket): SolarActivity {
  return {
    timestamp: new Date(row.timestamp as string).getTime(),
    kpIndex: row.kp_index as number,
    kpLabel: row.kp_label as string,
    xrayFlux: row.xray_flux as number,
    xrayClass: row.xray_class as string,
    protonFlux1MeV: row.proton_flux_1mev as number,
    protonFlux10MeV: row.proton_flux_10mev as number,
    protonFlux100MeV: row.proton_flux_100mev as number,
    radiationRisk: row.radiation_risk as SolarActivity["radiationRisk"],
  };
}

function rowToEvent(row: RowDataPacket): ISSEvent {
  return {
    id: row.id as string,
    type: row.type as ISSEvent["type"],
    title: row.title as string,
    description: row.description as string,
    status: row.status as ISSEvent["status"],
    scheduledStart: new Date(row.scheduled_start as string).getTime(),
    scheduledEnd: new Date(row.scheduled_end as string).getTime(),
    actualStart:
      row.actual_start != null
        ? new Date(row.actual_start as string).getTime()
        : null,
    actualEnd:
      row.actual_end != null
        ? new Date(row.actual_end as string).getTime()
        : null,
    metadata:
      typeof row.metadata === "string"
        ? (JSON.parse(row.metadata) as Record<string, string>)
        : (row.metadata as Record<string, string>) ?? {},
  };
}

// ─── Archive Functions ────────────────────────────────────────────────────────

/**
 * Optional telemetry-sourced extras that can be archived alongside each
 * orbital state row. Passing undefined skips the column.
 */
export interface OrbitalArchiveExtras {
  betaAngle?: number | null;
  issMassKg?: number | null;
  momentumPercent?: number | null;
  /** Radial offset between our SGP4 position and NASA GNC state vector (km) */
  gncDeltaRKm?: number | null;
  /** Velocity-magnitude offset between SGP4 and NASA GNC state vector (m/s) */
  gncDeltaVMs?: number | null;
}

export async function archiveOrbitalState(
  state: Partial<OrbitalState>,
  extras: OrbitalArchiveExtras = {}
): Promise<void> {
  const db = getPool();
  const ts = state.timestamp != null ? new Date(state.timestamp) : new Date();
  // Prefer extras.betaAngle (from direct NASA channel) over state.betaAngle
  // (SGP4-derived), falling back to whichever is defined. A value of 0 means
  // the Lightstreamer channel hasn't streamed yet (deriveTelemetry's num()
  // returns 0 for missing channels), so treat 0 as "no data" and fall back to
  // the SGP4 estimate rather than archiving a fake zero.
  const betaAngle =
    extras.betaAngle != null && extras.betaAngle !== 0
      ? extras.betaAngle
      : state.betaAngle != null && state.betaAngle !== 0
        ? state.betaAngle
        : null;
  await db.execute(
    `INSERT INTO orbital_state
       (timestamp, latitude, longitude, altitude, velocity, speed_kmh,
        period_s, inclination, eccentricity, apoapsis, periapsis,
        revolution_number, is_in_sunlight,
        beta_angle, iss_mass_kg, momentum_percent,
        gnc_delta_r_km, gnc_delta_v_ms)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      ts,
      state.lat ?? 0,
      state.lon ?? 0,
      state.altitude ?? 0,
      state.velocity ?? 0,
      state.speedKmH ?? 0,
      state.period != null ? state.period * 60 : null,
      state.inclination ?? null,
      state.eccentricity ?? null,
      state.apoapsis ?? null,
      state.periapsis ?? null,
      state.revolutionNumber ?? 0,
      state.isInSunlight ? 1 : 0,
      betaAngle,
      // 0 here means the NASA channel hasn't streamed — archive null, not a
      // fake zero, so history/sparklines aren't polluted (ISS mass is never 0,
      // and momentum % reads 0 only when the channel is absent).
      extras.issMassKg != null && extras.issMassKg !== 0 ? extras.issMassKg : null,
      extras.momentumPercent != null && extras.momentumPercent !== 0 ? extras.momentumPercent : null,
      extras.gncDeltaRKm ?? null,
      extras.gncDeltaVMs ?? null,
    ]
  );
}

/**
 * Store one set of orbit elements. Does nothing if that exact set is already
 * stored, so it is safe to call again after a restart.
 */
export async function archiveTle(
  tle: { line1: string; line2: string },
  fetchedAtMs: number,
  epochMs: number
): Promise<void> {
  const db = getPool();
  await db.execute(
    `INSERT INTO tle_history (fetched_at, line1, line2, epoch)
     SELECT ?, ?, ?, ? FROM DUAL
     WHERE NOT EXISTS (
       SELECT 1 FROM tle_history WHERE line1 = ? AND line2 = ?
     )`,
    [new Date(fetchedAtMs), tle.line1, tle.line2, new Date(epochMs), tle.line1, tle.line2]
  );
}

export async function archiveSolar(solar: SolarActivity): Promise<void> {
  const db = getPool();
  await db.execute(
    `INSERT INTO space_weather
       (timestamp, kp_index, kp_label, xray_flux, xray_class,
        proton_flux_1mev, proton_flux_10mev, proton_flux_100mev,
        radiation_risk)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      new Date(solar.timestamp),
      solar.kpIndex,
      solar.kpLabel,
      solar.xrayFlux,
      solar.xrayClass,
      solar.protonFlux1MeV,
      solar.protonFlux10MeV,
      solar.protonFlux100MeV,
      solar.radiationRisk,
    ]
  );
}

export async function archiveTelemetryChannel(
  timestamp: number,
  channelId: string,
  value: string,
  status: string
): Promise<void> {
  const db = getPool();
  await db.execute(
    `INSERT INTO iss_telemetry (timestamp, channel_id, value, status)
     VALUES (?, ?, ?, ?)`,
    [new Date(timestamp), channelId, value, status]
  );
}

export async function upsertEvent(event: ISSEvent): Promise<void> {
  const db = getPool();
  await db.execute(
    `INSERT INTO events
       (id, type, title, description, status,
        scheduled_start, scheduled_end,
        actual_start, actual_end, metadata)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       type            = VALUES(type),
       title           = VALUES(title),
       description     = VALUES(description),
       status          = VALUES(status),
       scheduled_start = VALUES(scheduled_start),
       scheduled_end   = VALUES(scheduled_end),
       actual_start    = VALUES(actual_start),
       actual_end      = VALUES(actual_end),
       metadata        = VALUES(metadata)`,
    [
      event.id,
      event.type,
      event.title,
      event.description,
      event.status,
      new Date(event.scheduledStart),
      new Date(event.scheduledEnd),
      event.actualStart != null ? new Date(event.actualStart) : null,
      event.actualEnd != null ? new Date(event.actualEnd) : null,
      JSON.stringify(event.metadata),
    ]
  );
}

/**
 * Upsert an event from the upstream schedule feed (Space Devs).
 *
 * The feed only knows the *plan*: it always reports status "scheduled" and no
 * actual times. Unlike `upsertEvent`, an existing row's lifecycle (status,
 * actual_start, actual_end) is owned by `activateScheduledEvents` / admin
 * overrides and is NOT overwritten here. Overwriting it used to knock a live
 * event back to "scheduled" on every poll, which re-activated it with
 * actual_start = NOW() and reset the T+ timer every few minutes.
 *
 * One exception: if an event already went active but the feed now puts its
 * start in the future (the event slipped), it goes back to "scheduled" and
 * its actual_start is cleared.
 *
 * Assignment order matters: in MySQL/MariaDB, ON DUPLICATE KEY UPDATE
 * assignments see columns already updated earlier in the list. actual_start
 * and status are assigned first, so `status` there still means the stored value.
 */
export async function upsertScheduledEvent(event: ISSEvent): Promise<void> {
  const db = getPool();
  await db.execute(
    `INSERT INTO events
       (id, type, title, description, status,
        scheduled_start, scheduled_end,
        actual_start, actual_end, metadata)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       actual_start    = CASE WHEN status = 'active' AND VALUES(scheduled_start) > NOW()
                              THEN NULL ELSE actual_start END,
       status          = CASE WHEN status = 'active' AND VALUES(scheduled_start) > NOW()
                              THEN 'scheduled' ELSE status END,
       type            = VALUES(type),
       title           = VALUES(title),
       description     = VALUES(description),
       scheduled_start = VALUES(scheduled_start),
       scheduled_end   = VALUES(scheduled_end),
       metadata        = VALUES(metadata)`,
    [
      event.id,
      event.type,
      event.title,
      event.description,
      event.status,
      new Date(event.scheduledStart),
      new Date(event.scheduledEnd),
      event.actualStart != null ? new Date(event.actualStart) : null,
      event.actualEnd != null ? new Date(event.actualEnd) : null,
      JSON.stringify(event.metadata),
    ]
  );
}

// ─── Site Settings ────────────────────────────────────────────────────────────

export async function getSiteSetting(name: string): Promise<string | null> {
  const db = getPool();
  const [rows] = await db.execute<RowDataPacket[]>(
    `SELECT value FROM site_settings WHERE name = ?`,
    [name]
  );
  return rows.length > 0 ? (rows[0].value as string) : null;
}

export async function setSiteSetting(name: string, value: string): Promise<void> {
  const db = getPool();
  await db.execute(
    `INSERT INTO site_settings (name, value, updated_at) VALUES (?, ?, ?)
     ON DUPLICATE KEY UPDATE value = VALUES(value), updated_at = VALUES(updated_at)`,
    [name, value, new Date()]
  );
}

export async function deleteSiteSetting(name: string): Promise<void> {
  const db = getPool();
  await db.execute(`DELETE FROM site_settings WHERE name = ?`, [name]);
}

// ─── Docking Overrides ────────────────────────────────────────────────────────

export interface DockingOverride {
  vehicleName: string;
  port: string;
  feedPort: string;
  note: string | null;
  updatedAt: number;
}

export async function getDockingOverrides(): Promise<DockingOverride[]> {
  const db = getPool();
  const [rows] = await db.execute<RowDataPacket[]>(
    `SELECT vehicle_name, port, feed_port, note, updated_at FROM docking_overrides`
  );
  return rows.map((r) => ({
    vehicleName: r.vehicle_name as string,
    port: r.port as string,
    feedPort: r.feed_port as string,
    note: (r.note as string | null) ?? null,
    updatedAt: new Date(r.updated_at as string).getTime(),
  }));
}

export async function setDockingOverride(
  vehicleName: string,
  port: string,
  feedPort: string,
  note: string | null
): Promise<void> {
  const db = getPool();
  await db.execute(
    `INSERT INTO docking_overrides (vehicle_name, port, feed_port, note, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       port = VALUES(port), feed_port = VALUES(feed_port),
       note = VALUES(note), updated_at = VALUES(updated_at)`,
    [vehicleName, port, feedPort, note, new Date()]
  );
}

/** Returns true if an override was removed. */
export async function deleteDockingOverride(vehicleName: string): Promise<boolean> {
  const db = getPool();
  const [result] = await db.execute(
    `DELETE FROM docking_overrides WHERE vehicle_name = ?`,
    [vehicleName]
  );
  return ((result as { affectedRows?: number }).affectedRows ?? 0) > 0;
}

// ─── Query Functions ──────────────────────────────────────────────────────────

const METRIC_COLUMN_ALLOWLIST = new Set([
  "altitude",
  "velocity",
  "speed_kmh",
  "latitude",
  "longitude",
  "inclination",
  "beta_angle",
  "iss_mass_kg",
  "momentum_percent",
  "gnc_delta_r_km",
  "gnc_delta_v_ms",
]);

export async function getMetricHistory(
  column: string,
  hours: number,
  maxPoints: number
): Promise<{ timestamp: number; value: number }[]> {
  if (!METRIC_COLUMN_ALLOWLIST.has(column)) {
    throw new Error(`Column "${column}" is not allowed`);
  }

  const db = getPool();

  // These numeric values are clamped to safe integers and INTERPOLATED rather
  // than bound as placeholders. mysql2's binary prepared-statement protocol
  // sends every JS number as a DOUBLE, which strict MySQL rejects for
  // INTERVAL ? / LIMIT ? ("Incorrect arguments to mysqld_stmt_execute").
  // `column` is allowlisted above, so there is no injection surface here.
  const safeHours = Math.min(Math.max(Math.trunc(hours) || 0, 1), 24 * 30); // 1h..30d
  const safeMaxPoints = Math.min(Math.max(Math.trunc(maxPoints) || 0, 1), 1000);
  const safeColumn = column;

  // Count total rows in the window first
  const [countRows] = await db.execute<RowDataPacket[]>(
    `SELECT COUNT(*) AS total
     FROM orbital_state
     WHERE timestamp >= DATE_SUB(NOW(), INTERVAL ${safeHours} HOUR)`
  );
  const total = Number(countRows[0]?.total ?? 0);

  if (total === 0) return [];

  const mapRows = (rows: RowDataPacket[]) =>
    rows.map((r) => ({
      timestamp: new Date(r.timestamp as string).getTime(),
      value: r.value as number,
    }));

  // No downsampling needed — return every row in the window. (The previous
  // `rn % 1 = 1` predicate matched nothing when total <= maxPoints, so small
  // windows came back empty and sparklines rendered blank.)
  if (total <= safeMaxPoints) {
    const [rows] = await db.execute<RowDataPacket[]>(
      `SELECT timestamp, ${safeColumn} AS value
       FROM orbital_state
       WHERE timestamp >= DATE_SUB(NOW(), INTERVAL ${safeHours} HOUR)
       ORDER BY timestamp`
    );
    return mapRows(rows);
  }

  // Downsample by selecting every `step`-th row. `(rn - 1) % step = 0` keeps
  // rows 1, 1+step, 1+2*step, … and is correct for any step >= 1.
  const step = Math.floor(total / safeMaxPoints);
  const [rows] = await db.execute<RowDataPacket[]>(
    `SELECT timestamp, value
     FROM (
       SELECT timestamp, ${safeColumn} AS value,
              ROW_NUMBER() OVER (ORDER BY timestamp) AS rn
       FROM orbital_state
       WHERE timestamp >= DATE_SUB(NOW(), INTERVAL ${safeHours} HOUR)
     ) ranked
     WHERE (rn - 1) % ${step} = 0
     ORDER BY timestamp`
  );

  return mapRows(rows);
}

export async function getActiveEvents(): Promise<ISSEvent[]> {
  const db = getPool();
  const [rows] = await db.execute<RowDataPacket[]>(
    `SELECT * FROM events
     WHERE status IN ('scheduled', 'active')
     ORDER BY scheduled_start`
  );
  return rows.map(rowToEvent);
}

/** Events overlapping a [startMs, endMs) window — used to build the crew timeline. */
export async function getEventsForDay(
  startMs: number,
  endMs: number
): Promise<ISSEvent[]> {
  const db = getPool();
  const [rows] = await db.execute<RowDataPacket[]>(
    `SELECT * FROM events
     WHERE scheduled_start < ? AND scheduled_end > ?
     ORDER BY scheduled_start`,
    [new Date(endMs), new Date(startMs)]
  );
  return rows.map(rowToEvent);
}

/** All events, most-recent first — used by the admin panel to list/manage them. */
export async function getAllEvents(limit = 100): Promise<ISSEvent[]> {
  const db = getPool();
  const safeLimit = Math.min(Math.max(Math.trunc(limit) || 0, 1), 500);
  const [rows] = await db.execute<RowDataPacket[]>(
    `SELECT * FROM events ORDER BY scheduled_start DESC LIMIT ${safeLimit}`
  );
  return rows.map(rowToEvent);
}

export async function getUpcomingEvents(limit = 5): Promise<ISSEvent[]> {
  const db = getPool();
  // Interpolate a clamped integer rather than binding `LIMIT ?` — mysql2 sends
  // numbers as DOUBLE, which strict MySQL rejects for LIMIT. Previously this
  // could throw and make the whole /api/events response 500.
  const safeLimit = Math.min(Math.max(Math.trunc(limit) || 0, 1), 100);
  const [rows] = await db.execute<RowDataPacket[]>(
    `SELECT * FROM events
     WHERE scheduled_start >= NOW()
       AND status = 'scheduled'
     ORDER BY scheduled_start
     LIMIT ${safeLimit}`
  );
  return rows.map(rowToEvent);
}

/**
 * Get the most recent value for each telemetry channel at or before a timestamp.
 * Uses a window of 30 seconds before the target to find the latest archived values.
 */
async function getTelemetryChannelsAt(
  timestamp: number
): Promise<Record<string, LightstreamerChannel> | null> {
  const db = getPool();
  const ts = new Date(timestamp);
  const windowStart = new Date(timestamp - 30_000);

  const [rows] = await db.execute<RowDataPacket[]>(
    `SELECT channel_id, value, status, timestamp
     FROM iss_telemetry
     WHERE timestamp BETWEEN ? AND ?
     ORDER BY timestamp DESC`,
    [windowStart, ts]
  );

  if (rows.length === 0) return null;

  const channels: Record<string, LightstreamerChannel> = {};
  for (const row of rows) {
    const id = row.channel_id as string;
    if (channels[id]) continue; // already have a newer value
    channels[id] = {
      value: row.value as string,
      status: row.status as string,
      timestamp: new Date(row.timestamp as string).getTime(),
    };
  }

  return Object.keys(channels).length > 0 ? channels : null;
}

export async function getSnapshotAt(timestamp: number): Promise<Snapshot> {
  const db = getPool();
  const ts = new Date(timestamp);

  const [orbitalRows, solarRows, eventRows, channels] = await Promise.all([
    db.execute<RowDataPacket[]>(
      `SELECT * FROM orbital_state
       WHERE timestamp <= ?
       ORDER BY timestamp DESC
       LIMIT 1`,
      [ts]
    ).then(([rows]) => rows),
    db.execute<RowDataPacket[]>(
      `SELECT * FROM space_weather
       WHERE timestamp <= ?
       ORDER BY timestamp DESC
       LIMIT 1`,
      [ts]
    ).then(([rows]) => rows),
    // The event in progress at that time: started by then and not yet ended.
    // The recorded start and end are used where the tracker recorded them.
    db.execute<RowDataPacket[]>(
      `SELECT * FROM events
       WHERE COALESCE(actual_start, scheduled_start) <= ?
         AND COALESCE(actual_end, scheduled_end) > ?
         AND status <> 'cancelled'
       ORDER BY scheduled_start DESC
       LIMIT 1`,
      [ts, ts]
    ).then(([rows]) => rows),
    getTelemetryChannelsAt(timestamp),
  ]);

  const orbital =
    orbitalRows.length > 0 ? rowToOrbitalState(orbitalRows[0]) : null;

  if (!orbital) {
    throw new Error(`No orbital state found at or before ${ts.toISOString()}`);
  }

  const [sunlightChangeIn, upcomingRows] = await Promise.all([
    getSunlightChangeIn(orbital.timestamp, timestamp, orbital.isInSunlight),
    db.execute<RowDataPacket[]>(
      `SELECT * FROM events
       WHERE scheduled_start > ?
         AND status <> 'cancelled'
       ORDER BY scheduled_start
       LIMIT 5`,
      [ts]
    ).then(([rows]) => rows),
  ]);
  // The countdowns are not archived, so they are read back from the archive itself.
  if (orbital.isInSunlight) orbital.sunsetIn = sunlightChangeIn;
  else orbital.sunriseIn = sunlightChangeIn;

  // Reconstruct telemetry from archived channels if available
  let telemetry = null;
  if (channels) {
    const { deriveTelemetry } = await import("@/lib/telemetry/lightstreamer-client");
    telemetry = deriveTelemetry(channels);
  }

  return {
    timestamp,
    orbital,
    telemetry,
    solar: solarRows.length > 0 ? rowToSolar(solarRows[0]) : null,
    activeEvent: eventRows.length > 0 ? eventAsOf(rowToEvent(eventRows[0]), timestamp) : null,
    upcomingEvents: upcomingRows.map((row) => eventAsOf(rowToEvent(row), timestamp)),
  };
}

/** Longer than one orbit, so the next crossing is inside it unless there is none. */
const SUNLIGHT_SEARCH_MS = 100 * 60 * 1000;

/**
 * Seconds from `atMs` until the archive next shows the station crossing
 * between sunlight and shadow, or null (no crossing in the next orbit, or a
 * hole in the archive where it would be). `rowMs` is the archived row in use.
 */
async function getSunlightChangeIn(
  rowMs: number,
  atMs: number,
  isInSunlight: boolean
): Promise<number | null> {
  const db = getPool();
  const [changeRows] = await db.execute<RowDataPacket[]>(
    `SELECT timestamp FROM orbital_state
     WHERE timestamp > ? AND timestamp <= ? AND is_in_sunlight = ?
     ORDER BY timestamp
     LIMIT 1`,
    [new Date(rowMs), new Date(rowMs + SUNLIGHT_SEARCH_MS), isInSunlight ? 0 : 1]
  );
  if (changeRows.length === 0) return null;
  const changeAt = new Date(changeRows[0].timestamp as string);

  const [previousRows] = await db.execute<RowDataPacket[]>(
    `SELECT timestamp FROM orbital_state
     WHERE timestamp < ?
     ORDER BY timestamp DESC
     LIMIT 1`,
    [changeAt]
  );
  const previousAtMs =
    previousRows.length > 0 ? new Date(previousRows[0].timestamp as string).getTime() : null;

  return secondsToSunlightChange(atMs, changeAt.getTime(), previousAtMs);
}

/**
 * Transition scheduled → active and active → completed based on wall-clock time.
 * Returns the total number of rows updated across both statements.
 */
export async function activateScheduledEvents(): Promise<number> {
  const db = getPool();
  let total = 0;

  const [activateResult] = await db.execute(
    `UPDATE events
     SET status = 'active', actual_start = COALESCE(actual_start, NOW())
     WHERE status = 'scheduled' AND scheduled_start <= NOW()`
  );
  total += (activateResult as { affectedRows?: number }).affectedRows ?? 0;

  const [completeResult] = await db.execute(
    `UPDATE events
     SET status = 'completed', actual_end = NOW()
     WHERE status = 'active' AND scheduled_end <= NOW()`
  );
  total += (completeResult as { affectedRows?: number }).affectedRows ?? 0;

  return total;
}

/**
 * Manually set an event's status (admin override). Stamps actual_start when
 * activating (preserving any existing start) and actual_end when completing.
 * Returns true if a matching event row was updated.
 */
export async function setEventStatus(
  id: string,
  status: ISSEvent["status"]
): Promise<boolean> {
  const db = getPool();
  const [result] = await db.execute(
    `UPDATE events
     SET status = ?,
         actual_start = CASE WHEN ? = 'active'    THEN COALESCE(actual_start, NOW()) ELSE actual_start END,
         actual_end   = CASE WHEN ? = 'completed' THEN NOW() ELSE actual_end END
     WHERE id = ?`,
    [status, status, status, id]
  );
  return ((result as { affectedRows?: number }).affectedRows ?? 0) > 0;
}

/**
 * Delete scheduled events that are no longer returned by the upstream API.
 * `currentIds` is the set of event IDs from the latest poll.  Only affects
 * future events sourced from Space Devs so we don't touch historical records
 * that aged out of the API naturally.  Returns the number of rows deleted.
 */
export async function removeStaleEvents(
  currentIds: string[]
): Promise<number> {
  if (currentIds.length === 0) return 0;
  const db = getPool();
  // Use query() instead of execute() — execute() doesn't support
  // dynamic placeholder counts reliably in all mysql2 versions
  const [result] = await db.query(
    `DELETE FROM events
     WHERE status = 'scheduled'
       AND scheduled_start >= NOW()
       AND id LIKE 'spacedevs-%'
       AND id NOT IN (?)`,
    [currentIds]
  );
  return (result as { affectedRows?: number }).affectedRows ?? 0;
}

/**
 * Return the single currently active ISS event, or null if none.
 */
export async function getCurrentActiveEvent(): Promise<ISSEvent | null> {
  const db = getPool();
  const [rows] = await db.execute<RowDataPacket[]>(
    `SELECT * FROM events
     WHERE status = 'active'
     ORDER BY scheduled_start
     LIMIT 1`
  );
  return rows.length > 0 ? rowToEvent(rows[0]) : null;
}

/**
 * Delete rows older than `retentionDays` from all time-series tables.
 * Returns the total number of rows deleted.
 *
 * tle_history is left out on purpose: it grows by a few short rows a day, and
 * old orbit elements cannot be fetched again once they are gone.
 */
export async function pruneOldData(retentionDays: number): Promise<number> {
  const db = getPool();
  let total = 0;

  const tables = [
    { name: "orbital_state", col: "timestamp" },
    { name: "space_weather", col: "timestamp" },
    { name: "iss_telemetry", col: "timestamp" },
  ];

  // Clamp + interpolate the integer (see getMetricHistory for why INTERVAL ?
  // cannot be bound via execute()). Table/column names are static constants.
  const safeDays = Math.min(Math.max(Math.trunc(retentionDays) || 0, 1), 3650);

  for (const { name, col } of tables) {
    const [result] = await db.execute(
      `DELETE FROM ${name} WHERE ${col} < DATE_SUB(NOW(), INTERVAL ${safeDays} DAY)`
    );
    const affected = (result as { affectedRows?: number }).affectedRows ?? 0;
    total += affected;
  }

  return total;
}

export async function incrementPageViews(): Promise<number> {
  const db = getPool();
  await db.execute(
    `UPDATE page_views SET count = count + 1 WHERE id = 1`
  );
  const [rows] = await db.execute<RowDataPacket[]>(
    `SELECT count FROM page_views WHERE id = 1`
  );
  return rows[0]?.count as number ?? 0;
}

/** Read the current page view count without incrementing. */
export async function getPageViews(): Promise<number> {
  const db = getPool();
  const [rows] = await db.execute<RowDataPacket[]>(
    `SELECT count FROM page_views WHERE id = 1`
  );
  return rows[0]?.count as number ?? 0;
}
