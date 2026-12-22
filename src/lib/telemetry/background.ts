/**
 * Background telemetry engine — singletons + pollers shared across the app.
 *
 * `cache` and `sseManager` are module-level singletons and MUST live in this
 * one shared module so that both the SSE route handler (which serves clients)
 * and the instrumentation boot hook (which arms the pollers at server start)
 * import the SAME instances. If the pollers were started from a separately
 * bundled module, Next could instantiate two copies — pollers writing to one
 * cache while clients read another — and nothing would ever appear to update.
 */

import { initializeSchema } from "@/lib/db";
import { TelemetryCache } from "@/lib/telemetry/cache";
import { SseManager } from "@/lib/telemetry/sse-manager";
import { pollTle, startTle, getCurrentTle, getTleSnapshot } from "@/lib/pollers/tle-poller";
import {
  TLE_SNAPSHOT_SETTING,
  createTleSnapshotSaver,
  decodeTleSnapshot,
  nextPollDelay,
} from "@/lib/pollers/tle-snapshot";
import { createTleArchiver } from "@/lib/pollers/tle-archive";
import { propagateFromTle } from "@/lib/pollers/sgp4-propagator";
import { pollSolarActivity } from "@/lib/pollers/solar";
import { pollSchedule } from "@/lib/pollers/schedule-poller";
import {
  SCHEDULE_ASKED_SETTING,
  decodeAskedAt,
  encodeAskedAt,
  scheduleStartDelay,
} from "@/lib/pollers/schedule-asked";
import { pollCrew } from "@/lib/pollers/crew-poller";
import { pollDocking, type DockingFeed } from "@/lib/pollers/docking-poller";
import {
  archiveOrbitalState,
  archiveSolar,
  archiveTelemetryChannel,
  archiveTle,
  pruneOldData,
  upsertEvent,
  upsertScheduledEvent,
  removeStaleEvents,
  activateScheduledEvents,
  getCurrentActiveEvent,
  getDockingOverrides,
  getSiteSetting,
  setSiteSetting,
  deleteSiteSetting,
} from "@/lib/db";
import type { DockedSpacecraft, ISSEvent } from "@/lib/types";
import {
  connectLightstreamer,
  deriveTelemetry,
  getLatestChannels,
  getLastItemUpdateAt,
} from "@/lib/telemetry/lightstreamer-client";
import {
  TLE_POLL_INTERVAL_MS,
  SGP4_TICK_INTERVAL_MS,
  SOLAR_POLL_INTERVAL_MS,
  SCHEDULE_POLL_INTERVAL_MS,
  SSE_BROADCAST_INTERVAL_MS,
  VISITOR_COUNT_INTERVAL_MS,
  CREW_POLL_INTERVAL_MS,
} from "@/lib/constants";
import { decideTelemetryStatus } from "@/lib/telemetry/telemetry-status";
import { closeStreamsOnStop } from "@/lib/telemetry/shutdown";

const TELEMETRY_ARCHIVE_INTERVAL_MS = 10_000; // Archive Lightstreamer data every 10s
const PRUNE_INTERVAL_MS = 24 * 60 * 60 * 1000; // Run prune daily
const PRUNE_RETENTION_DAYS = 30;

/**
 * Convert WGS84 geodetic (lat, lon, alt) to geocentric distance |r| in km.
 * Duplicate of the client-side helper in OrbitalParamsPanel; |r| is
 * frame-invariant so the result is directly comparable to NASA's
 * J2000 state-vector magnitude.
 */
function geocentricRadiusKm(latDeg: number, lonDeg: number, altKm: number): number {
  const a = 6378.137;
  const e2 = 0.00669437999014;
  const lat = (latDeg * Math.PI) / 180;
  const lon = (lonDeg * Math.PI) / 180;
  const sinLat = Math.sin(lat);
  const cosLat = Math.cos(lat);
  const N = a / Math.sqrt(1 - e2 * sinLat * sinLat);
  const x = (N + altKm) * cosLat * Math.cos(lon);
  const y = (N + altKm) * cosLat * Math.sin(lon);
  const z = (N * (1 - e2) + altKm) * sinLat;
  return Math.sqrt(x * x + y * y + z * z);
}

/**
 * Process-wide state lives on globalThis, not in module scope. Next bundles
 * this module separately for instrumentation.ts and for the stream route, so
 * module-level variables exist twice in one process. A module-level
 * `pollersStarted` flag therefore let both copies start a full set of pollers
 * (two Lightstreamer connections, two DB pools, every poll running twice).
 * Sharing cache + sseManager here too means the single set of pollers writes
 * to the same cache and broadcasts to the same clients the route serves.
 */
interface BackgroundState {
  cache: TelemetryCache;
  sseManager: SseManager;
  pollersStarted: boolean;
  /** Last raw docking feed (before overrides), for re-applying overrides. */
  dockingFeed: DockingFeed | null;
  /** Operator note shown with the telemetry alert bar while telemetry is stale. */
  telemetryNote: string | null;
  /** When the pollers started; the stale check gives NASA a grace period after boot. */
  pollersStartedAt: number;
}
const globalBg = globalThis as typeof globalThis & {
  __issTrackerBackground?: BackgroundState;
};
const state: BackgroundState = (globalBg.__issTrackerBackground ??= {
  cache: new TelemetryCache(),
  sseManager: new SseManager(),
  pollersStarted: false,
  dockingFeed: null,
  telemetryNote: null,
  pollersStartedAt: Date.now(),
});
// A state object created by an older build (dev hot reload) lacks newer fields.
state.dockingFeed ??= null;
state.telemetryNote ??= null;
state.pollersStartedAt ??= Date.now();

export const cache = state.cache;
export const sseManager = state.sseManager;

// ─── Telemetry feed status ──────────────────────────────────────────────────

const TELEMETRY_NOTE_SETTING = "telemetry_notice";

/** Is NASA telemetry currently missing? Uses receive time, not connection state. */
function telemetryDecision(now: number) {
  return decideTelemetryStatus({
    now,
    lastUpdateAt: getLastItemUpdateAt(),
    startedAt: state.pollersStartedAt,
  });
}

/** Recompute cache.telemetryStatus; clears the operator note once data flows again. */
function refreshTelemetryStatus(now: number): void {
  const { stale, recovered } = telemetryDecision(now);
  if (recovered && state.telemetryNote != null) {
    // Recovered: drop the note so a stale "we're aware" message can't
    // reappear, unreviewed, at the start of the next outage.
    state.telemetryNote = null;
    deleteSiteSetting(TELEMETRY_NOTE_SETTING).catch((err) =>
      console.error("[telemetry] Clearing notice failed:", err.message ?? err)
    );
    console.log("[telemetry] Feed recovered; operator notice cleared");
  }
  cache.telemetryStatus = {
    stale,
    lastUpdateAt: getLastItemUpdateAt(),
    note: stale ? state.telemetryNote : null,
  };
}

export function getTelemetryStatus() {
  refreshTelemetryStatus(Date.now());
  return cache.telemetryStatus;
}

/**
 * Set (string) or clear (null) the operator note. Persisted so it survives a
 * restart during an outage. Returns false (and stores nothing) if telemetry
 * is flowing, because the note only makes sense during an outage.
 */
export async function setTelemetryNote(note: string | null): Promise<boolean> {
  if (note != null && !telemetryDecision(Date.now()).stale) return false;
  if (note == null) await deleteSiteSetting(TELEMETRY_NOTE_SETTING);
  else await setSiteSetting(TELEMETRY_NOTE_SETTING, note);
  state.telemetryNote = note;
  refreshTelemetryStatus(Date.now());
  sseManager.broadcast("telemetry", cache.getTickPayload());
  return true;
}

/** Raw docking feed as last fetched (no overrides applied), or null. */
export function getDockingFeed(): DockingFeed | null {
  return state.dockingFeed;
}

/**
 * Overlay admin port overrides on the last raw docking feed, then update the
 * cache and push to clients. An override applies only while the feed still
 * reports the port it reported when the override was set, so once the
 * maintainer updates the feed (or the vehicle moves again) the feed wins and
 * a forgotten override can't pin a stale port. If the DB is unreachable the
 * raw feed is served.
 */
export async function applyDockingOverrides(): Promise<void> {
  const feed = state.dockingFeed;
  if (!feed) return;

  const overrides = await getDockingOverrides().catch((err) => {
    console.error("[docking] Loading overrides failed:", err.message ?? err);
    return [];
  });
  const byName = new Map(overrides.map((o) => [o.vehicleName.toLowerCase(), o]));

  const vehicles: DockedSpacecraft[] = feed.vehicles.map((v) => {
    const o = byName.get(v.name.toLowerCase());
    if (!o || o.feedPort.toLowerCase() !== v.port.toLowerCase()) return v;
    return {
      ...v,
      port: o.port,
      portOverride: { feedPort: v.port, note: o.note, updatedAt: o.updatedAt },
    };
  });

  cache.docking = vehicles;
  sseManager.broadcast("docking", vehicles);
}

export function ensurePollers() {
  if (state.pollersStarted) return;
  state.pollersStarted = true;
  state.pollersStartedAt = Date.now();

  // 0. Let a stop signal end the live streams, so the server can exit at once.
  closeStreamsOnStop(() => sseManager.closeAll());

  // 1. Initialize DB schema
  initializeSchema()
    .then(async () => {
      console.log("[stream] DB schema initialized successfully");
      // Restore an operator telemetry notice set before a restart.
      state.telemetryNote = await getSiteSetting(TELEMETRY_NOTE_SETTING).catch(() => null);
    })
    .catch((err) => {
      console.error("[stream] DB schema init failed:", err.message ?? err);
      console.error("[stream] MYSQL_URL:", process.env.MYSQL_URL ? "(set)" : "(not set, using default)");
    });

  // 2. TLE poller. Each new element set is archived, so passes can later be
  // worked out for a past time. Each fetch is also saved as a site setting:
  // a restart reuses it while it is under one poll interval old and times the
  // next fetch from it, so a run of restarts is not a run of requests to the
  // sources (CelesTrak answered those with 403).
  const archiveElements = createTleArchiver(archiveTle);
  const saveSnapshot = createTleSnapshotSaver((value) =>
    setSiteSetting(TLE_SNAPSHOT_SETTING, value)
  );
  const recordPoll = async (tle: Awaited<ReturnType<typeof pollTle>>) => {
    await archiveElements(tle);
    await saveSnapshot(getTleSnapshot());
  };
  const pollElements = () => {
    pollTle()
      .then(recordPoll)
      .catch((err) => {
        console.error("[stream] TLE poll failed:", err);
      });
  };
  const startedAt = Date.now();
  startTle(async () => decodeTleSnapshot(await getSiteSetting(TLE_SNAPSHOT_SETTING)))
    .then(async (tle) => {
      // A reused set is already archived and saved; only record a new fetch.
      const fetchedAt = getTleSnapshot()?.fetchedAt ?? null;
      if (fetchedAt === null || fetchedAt >= startedAt) await recordPoll(tle);
    })
    .catch((err) => {
      console.error("[stream] Initial TLE poll failed:", err);
    })
    .finally(() => {
      const delay = nextPollDelay(
        getTleSnapshot()?.fetchedAt ?? null,
        Date.now(),
        TLE_POLL_INTERVAL_MS
      );
      console.log(`[tle] Next fetch in ${Math.round(delay / 60_000)} min`);
      setTimeout(() => {
        pollElements();
        setInterval(pollElements, TLE_POLL_INTERVAL_MS);
      }, delay);
    });

  // 3. SGP4 tick: propagate position every second, archive every 10th tick.
  // Also maintain a sliding window of altitudes for reboost detection.
  let tickCount = 0;
  // Altitude history: 60 min × 60 samples/min = 3600 entries max (1 Hz)
  const ALTITUDE_WINDOW_MS = 60 * 60 * 1000;
  const altitudeHistory: { t: number; alt: number }[] = [];
  let lastReboostDetection = 0;
  const REBOOST_COOLDOWN_MS = 6 * 60 * 60 * 1000; // don't re-detect for 6h
  const REBOOST_THRESHOLD_KM = 2; // minimum sustained altitude gain

  setInterval(() => {
    const tle = getCurrentTle();
    if (!tle) return;

    const orbital = propagateFromTle(tle, new Date());
    if (!orbital) return;

    cache.orbital = orbital;
    tickCount += 1;

    if (tickCount % 10 === 0) {
      // Pull live-telemetry-sourced extras from the cache so sparklines
      // can chart beta angle, ISS mass, CMG momentum %, and the running
      // GNC state-vector offset between SGP4 and NASA's onboard propagator.
      const attitude = cache.telemetry?.attitude;
      const sv = cache.telemetry?.lab.gncStateVector;
      let gncDeltaRKm: number | null = null;
      let gncDeltaVMs: number | null = null;
      if (sv && (sv.xKm !== 0 || sv.yKm !== 0 || sv.zKm !== 0)) {
        const nasaR = Math.sqrt(sv.xKm * sv.xKm + sv.yKm * sv.yKm + sv.zKm * sv.zKm);
        const nasaV = Math.sqrt(sv.vxMs * sv.vxMs + sv.vyMs * sv.vyMs + sv.vzMs * sv.vzMs);
        const ourR = geocentricRadiusKm(orbital.lat, orbital.lon, orbital.altitude);
        const ourV = orbital.velocity * 1000; // km/s → m/s
        gncDeltaRKm = nasaR - ourR;
        gncDeltaVMs = nasaV - ourV;
      }
      archiveOrbitalState(orbital, {
        betaAngle: attitude?.betaAngle,
        issMassKg: attitude?.issMassKg,
        momentumPercent: attitude?.momentumPercent,
        gncDeltaRKm,
        gncDeltaVMs,
      }).catch((err) => {
        console.error("[stream] Orbital archive failed:", err);
      });
    }

    // Track altitude history (use apoapsis + periapsis mean to smooth the
    // once-per-orbit oscillation; this approximates semi-major axis offset)
    const meanAlt = (orbital.apoapsis + orbital.periapsis) / 2;
    const now = Date.now();
    altitudeHistory.push({ t: now, alt: meanAlt });
    // Trim to window
    while (altitudeHistory.length > 0 && now - altitudeHistory[0].t > ALTITUDE_WINDOW_MS) {
      altitudeHistory.shift();
    }

    // Reboost detection: compare current mean altitude to the minimum mean
    // altitude observed in the past hour. A sustained rise of more than
    // REBOOST_THRESHOLD_KM means the orbit got raised — that's a reboost.
    if (
      tickCount % 60 === 0 && // check once per minute
      altitudeHistory.length > 300 && // need ~5 min of data minimum
      now - lastReboostDetection > REBOOST_COOLDOWN_MS
    ) {
      const minEntry = altitudeHistory.reduce(
        (min, e) => (e.alt < min.alt ? e : min),
        altitudeHistory[0]
      );
      const climb = meanAlt - minEntry.alt;
      // Only flag if the minimum occurred at least 10 min ago (i.e. we're still
      // in the rise phase, not just catching a recent dip).
      const minAge = now - minEntry.t;
      if (climb >= REBOOST_THRESHOLD_KM && minAge > 10 * 60 * 1000) {
        lastReboostDetection = now;
        const eventId = `reboost-${Math.floor(minEntry.t / 1000)}`;
        const event = {
          id: eventId,
          type: "reboost" as const,
          title: `ISS Reboost (+${climb.toFixed(1)} km)`,
          description:
            `Orbital altitude raised by ${climb.toFixed(2)} km over the past ` +
            `${Math.round(minAge / 60000)} minutes. Detected from SGP4-propagated ` +
            `mean altitude. Apoapsis: ${orbital.apoapsis.toFixed(1)} km, ` +
            `periapsis: ${orbital.periapsis.toFixed(1)} km.`,
          status: "completed" as const,
          scheduledStart: minEntry.t,
          scheduledEnd: now,
          actualStart: minEntry.t,
          actualEnd: now,
          metadata: {
            source: "auto-detected",
            climbKm: climb.toFixed(2),
            apoapsisKm: orbital.apoapsis.toFixed(1),
            periapsisKm: orbital.periapsis.toFixed(1),
          },
        };
        upsertEvent(event)
          .then(() =>
            console.log(
              `[reboost] Detected: +${climb.toFixed(2)} km over ${Math.round(minAge / 60000)} min → ${eventId}`
            )
          )
          .catch((err) => console.error("[reboost] upsert failed:", err));
      }
    }
  }, SGP4_TICK_INTERVAL_MS);

  // 4. Lightstreamer: connect and refresh the raw channel map on callback.
  // We only track liveness here — the full telemetry tree is derived once per
  // broadcast tick (section 11), not on every one of the ~290 channel updates
  // NASA pushes per second (which was a needless CPU/GC hotspot).
  let lsUpdateCount = 0;
  connectLightstreamer(() => {
    lsUpdateCount++;
    if (lsUpdateCount <= 3 || lsUpdateCount % 500 === 0) {
      console.log(`[lightstreamer] ${lsUpdateCount} channel updates received`);
    }
  }).then((connected) => {
    if (connected) {
      console.log("[stream] Lightstreamer connected successfully");
    } else {
      console.warn("[stream] Lightstreamer could not connect — ISS Systems panel will show 'Awaiting telemetry'");
    }
  }).catch((err) => {
    console.error("[stream] Lightstreamer connect failed:", err);
  });

  // 5. Solar poller: fetch immediately, then on interval
  pollSolarActivity()
    .then((solar) => {
      if (solar) {
        cache.solar = solar;
        sseManager.broadcast("solar", solar);
        archiveSolar(solar).catch((err) => {
          console.error("[stream] Solar archive failed:", err);
        });
      }
    })
    .catch((err) => {
      console.error("[stream] Initial solar poll failed:", err);
    });

  setInterval(() => {
    pollSolarActivity()
      .then((solar) => {
        if (solar) {
          cache.solar = solar;
          sseManager.broadcast("solar", solar);
          archiveSolar(solar).catch((err) => {
            console.error("[stream] Solar archive failed:", err);
          });
        }
      })
      .catch((err) => {
        console.error("[stream] Solar poll failed:", err);
      });
  }, SOLAR_POLL_INTERVAL_MS);

  // 6. Archive Lightstreamer telemetry every 10 seconds
  setInterval(() => {
    const channels = getLatestChannels();
    const keys = Object.keys(channels);
    if (keys.length === 0) return;

    const ts = Date.now();
    for (const channelId of keys) {
      const ch = channels[channelId];
      archiveTelemetryChannel(ts, channelId, ch.value, ch.status).catch(() => {});
    }
  }, TELEMETRY_ARCHIVE_INTERVAL_MS);

  // 7. Prune old data daily (keep 30 days)
  const runPrune = () => {
    pruneOldData(PRUNE_RETENTION_DAYS)
      .then((deleted) => {
        if (deleted > 0) console.log(`[prune] Removed ${deleted} old rows (>${PRUNE_RETENTION_DAYS}d)`);
      })
      .catch((err) => console.error("[prune] Failed:", err.message ?? err));
  };
  // Run once on startup (delayed 30s to let schema init finish), then daily
  setTimeout(runPrune, 30_000);
  setInterval(runPrune, PRUNE_INTERVAL_MS);

  // 8. Schedule poller: fetch ISS events from Space Devs, upsert, activate/complete.
  // The time of each request is saved as a site setting: a restart skips its
  // fetch while that request is under one poll interval old and times the
  // next one from it, so a run of restarts is not a run of requests to the
  // source (Space Devs answered those with 429). The events are in the
  // database either way.
  const markScheduleAsked = () =>
    setSiteSetting(SCHEDULE_ASKED_SETTING, encodeAskedAt(Date.now())).catch((err) => {
      console.error("[schedule] Failed to save the request time:", err.message ?? err);
    });
  const runSchedulePoll = (askSource = true) => {
    // Saved before asking, so a restart during the request does not repeat it.
    const fetched: Promise<ISSEvent[] | null> = askSource
      ? markScheduleAsked().then(() => pollSchedule())
      : Promise.resolve(null);
    fetched
      .then(async (events) => {
        if (events === null) {
          // Not asked this time: the stored events stand.
        } else if (events.length > 0) {
          let upserted = 0;
          for (const event of events) {
            try {
              // Not upsertEvent: that would overwrite the live event's
              // status/actual_start and reset its timer on every poll.
              await upsertScheduledEvent(event);
              upserted++;
            } catch (err) {
              console.error("[schedule] upsertEvent failed:", err);
            }
          }
          console.log(`[schedule] Fetched ${events.length} ISS events, upserted ${upserted}`);

          // Remove DB events no longer in the upstream API
          const removed = await removeStaleEvents(events.map((e) => e.id)).catch((err) => {
            console.error("[schedule] removeStaleEvents failed:", err);
            return 0;
          });
          if (removed > 0) {
            console.log(`[schedule] Removed ${removed} stale event(s)`);
          }
        } else {
          console.log("[schedule] No ISS events returned from Space Devs");
        }

        // Transition scheduled → active → completed based on time
        const changed = await activateScheduledEvents().catch((err) => {
          console.error("[schedule] activateScheduledEvents failed:", err);
          return 0;
        });
        if (changed > 0) {
          console.log(`[schedule] ${changed} event(s) transitioned status`);
        }

        // Update cache with the current active event (if any)
        const activeEvent = await getCurrentActiveEvent().catch(() => null);
        cache.activeEvent = activeEvent;
      })
      .catch((err) => {
        console.error("[schedule] Poll failed:", err);
      });
  };

  getSiteSetting(SCHEDULE_ASKED_SETTING)
    .catch(() => null)
    .then((raw) => {
      const askedAt = decodeAskedAt(raw);
      const delay = scheduleStartDelay(askedAt, Date.now(), SCHEDULE_POLL_INTERVAL_MS);
      if (askedAt !== null && delay > 0) {
        const minutesAgo = Math.max(0, Math.round((Date.now() - askedAt) / 60_000));
        console.log(`[schedule] Asked Space Devs ${minutesAgo} min ago, no fetch needed`);
        console.log(`[schedule] Next fetch in ${Math.round(delay / 60_000)} min`);
        // Still move stored events to active or completed, and load the active one.
        runSchedulePoll(false);
      }
      setTimeout(() => {
        runSchedulePoll();
        setInterval(() => runSchedulePoll(), SCHEDULE_POLL_INTERVAL_MS);
      }, delay);
    });

  // 9. Crew roster poller: fetch immediately, then every 6 hours
  const runCrewPoll = () => {
    pollCrew()
      .then((roster) => {
        if (roster) {
          cache.crew = roster;
          sseManager.broadcast("crew", roster);
        }
      })
      .catch((err) => {
        console.error("[stream] Crew poll failed:", err);
      });
  };

  runCrewPoll();
  setInterval(runCrewPoll, CREW_POLL_INTERVAL_MS);

  // 10. Docking status poller: fetch alongside crew (same interval)
  const runDockingPoll = () => {
    pollDocking()
      .then(async (feed) => {
        if (feed) {
          state.dockingFeed = feed;
          await applyDockingOverrides();
        }
      })
      .catch((err) => {
        console.error("[stream] Docking poll failed:", err);
      });
  };

  runDockingPoll();
  setInterval(runDockingPoll, CREW_POLL_INTERVAL_MS);

  // 11. Broadcast lightweight telemetry payload on interval. Derive the
  // telemetry tree once here (from the latest raw channels) instead of on
  // every Lightstreamer item update.
  setInterval(() => {
    const channels = getLatestChannels();
    if (Object.keys(channels).length > 0) {
      cache.telemetry = deriveTelemetry(channels);
    }
    refreshTelemetryStatus(Date.now());
    sseManager.broadcast("telemetry", cache.getTickPayload());
  }, SSE_BROADCAST_INTERVAL_MS);

  // 12. Visitor count broadcast
  setInterval(() => {
    const count = sseManager.getClientCount();
    cache.visitorCount = count;
    sseManager.broadcast("visitors", count);
  }, VISITOR_COUNT_INTERVAL_MS);
}
