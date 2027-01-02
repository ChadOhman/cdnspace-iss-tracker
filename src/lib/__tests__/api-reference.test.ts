/**
 * The API reference page against the routes it describes.
 */

import { describe, it, expect, jest } from "@jest/globals";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import {
  API_ENDPOINTS,
  NOT_ON_THE_PAGE,
  ORBITAL_FIELDS,
  PASS_DETAIL_FIELDS,
  PASS_FIELDS,
  PASS_SAMPLE_FIELDS,
  shape,
} from "../api-reference";
import { HISTORY_METRICS } from "../history-metrics";
import { propagateFromTle } from "../pollers/sgp4-propagator";
import { predictPasses } from "../pollers/pass-predictor";
import { computePassDetail } from "../pollers/pass-detail";

const SAMPLE_TLE = {
  line1: "1 25544U 98067A   24100.50000000  .00016717  00000-0  10270-3 0  9009",
  line2: "2 25544  51.6400 200.0000 0007417  35.5000 325.0000 15.49000000000009",
};
const NEAR_EPOCH = Date.UTC(2024, 3, 10);

const API_DIR = join(__dirname, "..", "..", "app", "api");

/** Every route file, as the address it serves and its source. */
function routeFiles(): { path: string; source: string }[] {
  const found: { path: string; source: string }[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name === "route.ts") {
        const segments = relative(API_DIR, dir).split(sep).filter(Boolean);
        const path = "/api/" + segments.map((s) => s.replace(/^\[(.+)\]$/, ":$1")).join("/");
        found.push({ path, source: readFileSync(full, "utf8") });
      }
    }
  };
  walk(API_DIR);
  return found;
}

const routes = routeFiles();
const sourceOf = (path: string) => routes.find((r) => r.path === path)?.source ?? "";

describe("the API reference", () => {
  it("accounts for every route and method, and names none that does not exist", () => {
    const served = routes.flatMap((r) =>
      [...r.source.matchAll(/export (?:async )?function (GET|POST|PUT|DELETE|PATCH)\b/g)].map(
        (m) => `${m[1]} ${r.path}`
      )
    );
    const described = API_ENDPOINTS.map((ep) => `${ep.method} ${ep.path}`);

    expect(served.length).toBeGreaterThan(10);
    expect(new Set(described).size).toBe(described.length);
    expect([...described, ...NOT_ON_THE_PAGE].sort()).toEqual([...served].sort());
  });

  it("lists exactly the query parameters each GET route reads", () => {
    for (const ep of API_ENDPOINTS.filter((e) => e.method === "GET")) {
      const read = [...sourceOf(ep.path).matchAll(/searchParams\.get\("(\w+)"\)/g)].map((m) => m[1]);
      const listed = (ep.params ?? []).filter((p) => p.where === "query").map((p) => p.name);
      expect({ path: ep.path, params: listed.sort() }).toEqual({ path: ep.path, params: [...new Set(read)].sort() });
    }
  });

  it("lists only body fields the route's code names", () => {
    for (const ep of API_ENDPOINTS) {
      const source = sourceOf(ep.path);
      for (const param of (ep.params ?? []).filter((p) => p.where === "body")) {
        expect({ path: ep.path, field: param.name, named: new RegExp(`\\b${param.name}\\b`).test(source) }).toEqual({
          path: ep.path,
          field: param.name,
          named: true,
        });
      }
    }
  });

  it("marks as operator-only exactly the routes that check the token", () => {
    for (const ep of API_ENDPOINTS) {
      expect({ path: ep.path, admin: Boolean(ep.admin) }).toEqual({
        path: ep.path,
        admin: sourceOf(ep.path).includes("isAdminAuthorized("),
      });
    }
  });

  it("gives /api/orbit the fields the propagator returns", () => {
    const orbital = propagateFromTle(SAMPLE_TLE as never, new Date(NEAR_EPOCH));
    expect(orbital).not.toBeNull();
    expect(ORBITAL_FIELDS.map(([name]) => name).sort()).toEqual(Object.keys(orbital ?? {}).sort());
  });

  it("gives /api/passes the fields the predictor returns", () => {
    const now = jest.spyOn(Date, "now").mockReturnValue(NEAR_EPOCH);
    const passes = predictPasses(SAMPLE_TLE as never, 45.5, -73.6, 48, 10);
    now.mockRestore();
    expect(passes.length).toBeGreaterThan(0);
    expect(PASS_FIELDS.map(([name]) => name).sort()).toEqual(Object.keys(passes[0]).sort());
  });

  it("gives /api/passes/detail the fields the pass detail returns", () => {
    const now = jest.spyOn(Date, "now").mockReturnValue(NEAR_EPOCH);
    const [pass] = predictPasses(SAMPLE_TLE as never, 45.5, -73.6, 48, 10);
    now.mockRestore();
    const detail = computePassDetail(SAMPLE_TLE as never, 45.5, -73.6, pass.riseTime, pass.setTime, 10);
    expect(detail).not.toBeNull();
    expect(PASS_DETAIL_FIELDS.map(([name]) => name).sort()).toEqual(Object.keys(detail ?? {}).sort());
    expect(PASS_SAMPLE_FIELDS.map(([name]) => name).sort()).toEqual(Object.keys(detail?.peak ?? {}).sort());
  });

  it("names every history series, and the limits the route applies", () => {
    const history = API_ENDPOINTS.find((ep) => ep.path === "/api/history");
    const metric = history?.params?.find((p) => p.name === "metric");
    for (const name of HISTORY_METRICS) expect(metric?.description).toContain(name);

    // The numbers on the page are the ones in the code.
    const source = sourceOf("/api/history");
    expect(source).toContain('searchParams.get("hours") ?? "24"');
    expect(source).toContain('searchParams.get("points") ?? "200"');
    expect(source).toContain("Math.min(hoursRaw, 24 * 30)");
    expect(source).toContain("Math.min(pointsRaw, 500)");
    expect(history?.params?.find((p) => p.name === "hours")?.description).toMatch(/Default 24\b.*720/);
    expect(history?.params?.find((p) => p.name === "points")?.description).toMatch(/Default 200\b.*500/);
  });

  it("states the pass limits the code applies", () => {
    const passes = API_ENDPOINTS.find((ep) => ep.path === "/api/passes");
    expect(sourceOf("/api/passes")).toContain("Math.max(0, Math.min(45, parsed))");
    expect(sourceOf("/api/passes")).toContain("predictPasses(tle, lat, lon, 48, minElev)");
    expect(passes?.params?.find((p) => p.name === "minElev")?.description).toMatch(/Default 10\b.*0 to 45/);
    expect(passes?.description).toContain("48 hours");

    const predictor = readFileSync(join(__dirname, "..", "pollers", "pass-predictor.ts"), "utf8");
    expect(predictor).toContain("const MAX_PASSES = 20;");
    expect(predictor).toContain("const STEP_SECONDS = 30;");
    expect(passes?.description).toContain("20 at most");
    expect(passes?.description).toContain("30 second steps");
  });
});

describe("shape", () => {
  it("writes one field to a line, with a comma after all but the last", () => {
    expect(shape([["a", "number", "first"], ["b", "string", ""]])).toBe(
      '{\n  "a": number,  // first\n  "b": string\n}'
    );
  });
});
