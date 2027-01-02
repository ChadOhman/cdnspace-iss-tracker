/**
 * What the API reference page (/api-docs) says about each endpoint.
 *
 * Kept apart from the page so a test can hold it to the route files: every
 * route is either described here or named in NOT_ON_THE_PAGE, the query
 * parameters listed are the ones the route reads, and the orbit and pass
 * fields are the ones the code returns.
 */

import { HISTORY_METRICS } from "@/lib/history-metrics";

export type ApiMethod = "GET" | "POST" | "PUT" | "DELETE";

export interface ApiParam {
  name: string;
  /** Where the value goes: the address, the JSON body, or the path. */
  where: "query" | "body" | "path";
  type: string;
  required: boolean;
  description: string;
}

export interface ApiEndpoint {
  method: ApiMethod;
  /** As the route is served, with `:name` for a path segment that varies. */
  path: string;
  /** Needs the operator's token. */
  admin?: boolean;
  description: string;
  params?: ApiParam[];
  response: string;
  /** Status codes other than 200, with what each means here. */
  errors?: string[];
}

/** One field of a JSON object: its name, its type, and a short note. */
export type ApiField = readonly [name: string, type: string, note: string];

/** A JSON object written out one field to a line, as the page shows it. */
export function shape(fields: readonly ApiField[], indent = ""): string {
  const width = Math.max(...fields.map(([name, type]) => `"${name}": ${type},`.length));
  const lines = fields.map(([name, type, note], i) => {
    const text = `"${name}": ${type}${i < fields.length - 1 ? "," : ""}`;
    return `${indent}  ${note ? `${text.padEnd(width)}  // ${note}` : text}`;
  });
  return `{\n${lines.join("\n")}\n${indent}}`;
}

export const ORBITAL_FIELDS: readonly ApiField[] = [
  ["timestamp", "number", "Unix ms of this position"],
  ["lat", "number", "degrees, north positive"],
  ["lon", "number", "degrees, east positive"],
  ["altitude", "number", "km above sea level"],
  ["velocity", "number", "km/s"],
  ["speedKmH", "number", "km/h"],
  ["period", "number", "minutes"],
  ["inclination", "number", "degrees"],
  ["eccentricity", "number", ""],
  ["apoapsis", "number", "km"],
  ["periapsis", "number", "km"],
  ["revolutionNumber", "number", "orbit number; 0 when it cannot be determined"],
  ["isInSunlight", "boolean", ""],
  ["sunriseIn", "number | null", "seconds; null while in sunlight"],
  ["sunsetIn", "number | null", "seconds; null while in shadow"],
  ["betaAngle", "number", "degrees"],
];

export const PASS_FIELDS: readonly ApiField[] = [
  ["riseTime", "number", "Unix ms"],
  ["riseAzimuth", "number", "degrees, 0 to 360"],
  ["maxTime", "number", "Unix ms of the highest point"],
  ["maxElevation", "number", "degrees above the horizon"],
  ["setTime", "number", "Unix ms"],
  ["setAzimuth", "number", "degrees, 0 to 360"],
  ["magnitude", "number", "estimated brightness; lower is brighter"],
  ["quality", "string", '"bright" | "good" | "fair" | "poor"; from elevation and magnitude'],
  ["visibility", "string", '"visible" | "twilight" | "daylight" | "shadow"'],
];

export const PASS_SAMPLE_FIELDS: readonly ApiField[] = [
  ["t", "number", "Unix ms"],
  ["az", "number", "degrees, 0 to 360, clockwise from north"],
  ["el", "number", "degrees above the horizon"],
  ["rangeKm", "number", "km from the place"],
  ["sunlit", "boolean", "false while the station is in Earth's shadow"],
];

export const PASS_DETAIL_FIELDS: readonly ApiField[] = [
  ["samples", "Sample[]", "the path from horizon to horizon"],
  ["stepSeconds", "number", "seconds between samples"],
  ["minElevation", "number", "degrees, as asked for"],
  ["start", "Sample", "first sample at or above minElev"],
  ["peak", "Sample", "the highest sample"],
  ["end", "Sample", "last sample at or above minElev"],
  ["shadowEntry", "Sample | null", "where the station goes into Earth's shadow"],
  ["shadowExit", "Sample | null", "where it comes out of it"],
  ["sunElevation", "number", "degrees; the Sun over the place at the peak"],
  ["sky", "string", '"dark" | "twilight" | "daylight"'],
  ["visibility", "string", '"visible" | "twilight" | "daylight" | "shadow"'],
  ["tleEpoch", "number", "Unix ms of the orbit elements used"],
];

export const SOLAR_FIELDS: readonly ApiField[] = [
  ["timestamp", "number", "Unix ms of this reading"],
  ["kpIndex", "number", "0 to 9"],
  ["kpLabel", "string", ""],
  ["xrayFlux", "number", "W/m²"],
  ["xrayClass", "string", 'GOES class, such as "B1.2"'],
  ["protonFlux1MeV", "number", "pfu"],
  ["protonFlux10MeV", "number", "pfu"],
  ["protonFlux100MeV", "number", "pfu"],
  ["radiationRisk", "string", '"low" | "moderate" | "high" | "severe"'],
];

export const EVENT_FIELDS: readonly ApiField[] = [
  ["id", "string", ""],
  ["type", "string", '"eva" | "docking" | "undocking" | "berthing" | "reboost" | "maneuver"'],
  ["title", "string", ""],
  ["description", "string", ""],
  ["status", "string", '"scheduled" | "active" | "completed" | "cancelled"'],
  ["scheduledStart", "number", "Unix ms"],
  ["scheduledEnd", "number", "Unix ms"],
  ["actualStart", "number | null", "Unix ms"],
  ["actualEnd", "number | null", "Unix ms"],
  ["metadata", "object", "string values"],
];

const EVENT = `Event = ${shape(EVENT_FIELDS)}`;

const ADMIN_NOTE = "Needs the operator's token in an Authorization: Bearer header.";
const UNAUTHORIZED = "401: no token, or the wrong one";

/** The endpoints the page describes, in the order it shows them. */
export const API_ENDPOINTS: readonly ApiEndpoint[] = [
  {
    method: "GET",
    path: "/api/orbit",
    description:
      "Where the station is now, and its orbit. Worked out when you ask, from the latest orbit elements.",
    response: shape(ORBITAL_FIELDS),
    errors: ["503: no orbit elements have been loaded yet", "500: the position could not be computed"],
  },
  {
    method: "GET",
    path: "/api/passes",
    description:
      "Passes of the station over a place in the next 48 hours, soonest first, 20 at most. A pass is listed when the station climbs above minElev, whether or not it can be seen. visibility says if it can: visible takes a dark sky (the Sun at least 6 degrees down at the place) and a station in sunlight; twilight means the Sun is less than 6 degrees down; daylight means the Sun is up; shadow means the station is in Earth's shadow all the time it is above minElev. quality and magnitude do not take this into account. Times are worked out in 30 second steps.",
    params: [
      { name: "lat", where: "query", type: "number", required: true, description: "Latitude in degrees, -90 to 90" },
      { name: "lon", where: "query", type: "number", required: true, description: "Longitude in degrees, -180 to 180" },
      {
        name: "minElev",
        where: "query",
        type: "number",
        required: false,
        description: "Lowest peak, in degrees above the horizon, a pass may have. Default 10. Held to 0 to 45.",
      },
    ],
    response: `[\n  ${shape(PASS_FIELDS, "  ")}\n]`,
    errors: [
      "400: lat or lon is missing, not a number, or out of range",
      "503: no orbit elements have been loaded yet",
      "500: the passes could not be computed",
    ],
  },
  {
    method: "GET",
    path: "/api/passes/detail",
    description:
      "One pass in full: the station's path across the sky from horizon to horizon in 5 second steps, and whether it can be seen by eye, worked out as for visibility in /api/passes. Name the pass by the place and by its riseTime and setTime from /api/passes.",
    params: [
      { name: "lat", where: "query", type: "number", required: true, description: "Latitude in degrees, -90 to 90" },
      { name: "lon", where: "query", type: "number", required: true, description: "Longitude in degrees, -180 to 180" },
      { name: "rise", where: "query", type: "number", required: true, description: "riseTime of the pass, Unix ms" },
      {
        name: "set",
        where: "query",
        type: "number",
        required: true,
        description: "setTime of the pass, Unix ms. No more than 30 minutes after rise.",
      },
      {
        name: "minElev",
        where: "query",
        type: "number",
        required: false,
        description: "The minElev the pass was listed with. Default 10. Held to 0 to 45.",
      },
    ],
    response: `${shape(PASS_DETAIL_FIELDS)}\n\nSample = ${shape(PASS_SAMPLE_FIELDS)}`,
    errors: [
      "400: lat, lon, rise or set is missing, not a number, or out of range",
      "404: the station does not come above the horizon in that window",
      "503: no orbit elements have been loaded yet",
      "500: the pass could not be computed",
    ],
  },
  {
    method: "GET",
    path: "/api/telemetry/stream",
    description:
      "A Server-Sent Events stream. The first message is a telemetry event holding everything. After that a smaller telemetry event arrives about once a second, a visitors event every 5 seconds, and solar, crew and docking events each time those are refreshed. Each open connection counts toward the site's online number and adds one page view.",
    response: `event: telemetry (first message)
data: { orbital, telemetry, solar, activeEvent, crew, docking, visitorCount, telemetryStatus }

event: telemetry (about once a second)
data: { orbital, telemetry, activeEvent, visitorCount, telemetryStatus }

event: visitors    data: number
event: solar       data: the object /api/weather returns
event: crew        data: array of crew members
event: docking     data: array of docked spacecraft

orbital is the object /api/orbit returns.
telemetry is null while the station's telemetry feed is not arriving.
telemetryStatus = { "stale": boolean, "lastUpdateAt": number | null, "note": string | null }`,
  },
  {
    method: "GET",
    path: "/api/weather",
    description:
      "Space weather now: the Kp index, X-ray flux, proton flux and a radiation risk level. Kept for 60 seconds between requests.",
    response: shape(SOLAR_FIELDS),
    errors: ["503: the source could not be read and nothing is cached"],
  },
  {
    method: "GET",
    path: "/api/events",
    description:
      "Station events such as spacewalks, dockings and reboosts. active holds every event whose status is scheduled or active, earliest first. upcoming holds the next 5 scheduled events that have not started.",
    response: `{ "active": Event[], "upcoming": Event[] }\n\n${EVENT}`,
    errors: ["500: the events could not be read"],
  },
  {
    method: "GET",
    path: "/api/timeline",
    description:
      "The crew timeline for one GMT day: a representative daily routine with that day's scheduled events laid over it. It is not the crew's actual schedule.",
    params: [
      {
        name: "timestamp",
        where: "query",
        type: "ISO 8601",
        required: false,
        description: "A moment in the day you want. Default: now.",
      },
    ],
    response: `{
  "dayStart": number,   // Unix ms of 00:00 GMT that day
  "activities": [
    {
      "name": string,
      "type": string,      // "sleep" | "science" | "exercise" | "meal" | "eva" | "maneuver" | "dpc" | "off-duty" | "other"
      "startTime": number, // Unix ms
      "endTime": number,   // Unix ms
      "notes": string      // optional
    }
  ]
}`,
    errors: ["400: timestamp is not a date"],
  },
  {
    method: "GET",
    path: "/api/history",
    description:
      "One series from the archive of the station's orbit, oldest first. When the window holds more rows than points, every Nth row is returned, which can be up to about twice points.",
    params: [
      {
        name: "metric",
        where: "query",
        type: "string",
        required: true,
        description: `One of: ${HISTORY_METRICS.join(", ")}`,
      },
      {
        name: "hours",
        where: "query",
        type: "number",
        required: false,
        description: "How far back to go, in whole hours. Default 24. At most 720 (30 days).",
      },
      {
        name: "points",
        where: "query",
        type: "number",
        required: false,
        description: "How many samples to aim for. Default 200. At most 500.",
      },
    ],
    response: `[\n  { "timestamp": number, "value": number }   // timestamp in Unix ms\n]`,
    errors: [
      "400: metric is missing or not in the list, or hours or points is not a positive number",
      "500: the archive could not be read",
    ],
  },
  {
    method: "GET",
    path: "/api/snapshot",
    description:
      "The station as the archive has it at a past moment: the last recorded orbit, space weather and telemetry at or before that time, the event in progress then, and up to 5 events still to come.",
    params: [
      {
        name: "timestamp",
        where: "query",
        type: "ISO 8601",
        required: true,
        description: "The moment you want, such as 2026-12-24T12:00:00Z",
      },
    ],
    response: `{
  "timestamp": number,          // Unix ms, the moment you asked for
  "orbital": { ... },           // the object /api/orbit returns
  "telemetry": { ... } | null,  // null when no telemetry was archived then
  "solar": { ... } | null,      // the object /api/weather returns
  "activeEvent": Event | null,
  "upcomingEvents": Event[]
}`,
    errors: [
      "400: timestamp is missing or not a date",
      "404: nothing was archived at or before that time",
      "500: the archive could not be read",
    ],
  },
  {
    method: "GET",
    path: "/api/live-streams",
    description:
      "The YouTube video now live on each of the station's video streams. Looked up at most every 10 minutes.",
    response: `{ "streams": [ { "id": string, "label": string, "videoId": string } ] }`,
  },
  {
    method: "GET",
    path: "/api/build",
    description: "Which build of the site is running.",
    response: `{ "buildId": string }`,
  },
  {
    method: "GET",
    path: "/api/admin/events",
    admin: true,
    description: `Up to 200 events, latest first. ${ADMIN_NOTE}`,
    response: "Event[]",
    errors: [UNAUTHORIZED, "500: the events could not be read"],
  },
  ...(["POST", "PUT"] as const).map(
    (method): ApiEndpoint => ({
      method,
      path: "/api/admin/events",
      admin: true,
      description: `Creates an event, or replaces the one with the same id. POST and PUT do the same thing. ${ADMIN_NOTE}`,
      params: [
        { name: "id", where: "body", type: "string", required: true, description: "The event's identifier" },
        { name: "type", where: "body", type: "string", required: true, description: "eva, docking, undocking, berthing, reboost or maneuver" },
        { name: "title", where: "body", type: "string", required: true, description: "Short title" },
        { name: "description", where: "body", type: "string", required: true, description: "Longer description" },
        { name: "status", where: "body", type: "string", required: true, description: "scheduled, active, completed or cancelled" },
        { name: "scheduledStart", where: "body", type: "number", required: true, description: "Planned start, Unix ms" },
        { name: "scheduledEnd", where: "body", type: "number", required: true, description: "Planned end, Unix ms" },
        { name: "actualStart", where: "body", type: "number", required: false, description: "Actual start, Unix ms" },
        { name: "actualEnd", where: "body", type: "number", required: false, description: "Actual end, Unix ms" },
        { name: "metadata", where: "body", type: "object", required: false, description: "Extra details, as string values" },
      ],
      response: `{ "ok": true, "id": string }`,
      errors: ["400: the body is not JSON, or a required field is missing", UNAUTHORIZED, "500: the event could not be saved"],
    })
  ),
  {
    method: "PUT",
    path: "/api/admin/events/:id",
    admin: true,
    description: `Changes one event's status. Send isActive or status. ${ADMIN_NOTE}`,
    params: [
      { name: "id", where: "path", type: "string", required: true, description: "The event's identifier" },
      { name: "isActive", where: "body", type: "boolean", required: false, description: "true makes the event active, false makes it completed" },
      { name: "status", where: "body", type: "string", required: false, description: "scheduled, active, completed or cancelled. Wins over isActive." },
    ],
    response: `{ "ok": true, "id": string, "status": string }`,
    errors: ["400: the body is not JSON, or has neither isActive nor status", UNAUTHORIZED, "404: no event has that id", "500: the event could not be updated"],
  },
];

/**
 * Routes that exist and are left off the page on purpose: tools for the
 * site's operator, all behind the same token. A new route has to be added
 * either to API_ENDPOINTS or here, or the test fails.
 */
export const NOT_ON_THE_PAGE: readonly string[] = [
  "GET /api/admin/docking",
  "POST /api/admin/docking",
  "DELETE /api/admin/docking",
  "GET /api/admin/telemetry-notice",
  "POST /api/admin/telemetry-notice",
  "DELETE /api/admin/telemetry-notice",
  "GET /api/admin/stats",
  "POST /api/admin/test-reboost",
];
