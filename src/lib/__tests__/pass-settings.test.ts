/**
 * Tests for the pass prediction settings shared by every pass list.
 */

import { describe, it, expect } from "@jest/globals";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import {
  DEFAULT_MIN_ELEV,
  PASS_COORD_DECIMALS,
  parseMinElev,
  passDetailUrl,
  passesUrl,
  readStoredMinElev,
  roundPassCoord,
} from "../pass-settings";

describe("parseMinElev", () => {
  it("accepts each of the choices", () => {
    expect(parseMinElev("5")).toBe(5);
    expect(parseMinElev("10")).toBe(10);
    expect(parseMinElev("20")).toBe(20);
  });

  it("falls back to the default for anything else", () => {
    for (const raw of [null, undefined, "", "15", "abc", "-5", "100"]) {
      expect(parseMinElev(raw)).toBe(DEFAULT_MIN_ELEV);
    }
  });
});

describe("readStoredMinElev", () => {
  it("is the default where there is no browser storage", () => {
    expect(readStoredMinElev()).toBe(DEFAULT_MIN_ELEV);
  });
});

describe("roundPassCoord", () => {
  it("keeps two decimal places, the precision the privacy page states", () => {
    expect(PASS_COORD_DECIMALS).toBe(2);
    expect(roundPassCoord(53.546123456)).toBe("53.55");
    expect(roundPassCoord("-113.493812")).toBe("-113.49");
  });

  it("writes no trailing zeros and no minus zero", () => {
    expect(roundPassCoord(53.5)).toBe("53.5");
    expect(roundPassCoord(53)).toBe("53");
    expect(roundPassCoord(-0.001)).toBe("0");
    expect(roundPassCoord(0)).toBe("0");
  });

  it("moves a place by no more than half a hundredth of a degree", () => {
    for (const value of [53.546123, -113.493812, 0.004999, -89.995001, 179.994999]) {
      expect(Math.abs(Number(roundPassCoord(value)) - value)).toBeLessThanOrEqual(0.005 + 1e-9);
    }
  });
});

describe("passesUrl", () => {
  it("sends the visitor's setting", () => {
    expect(passesUrl("53.55", "-113.49", 5)).toBe("/api/passes?lat=53.55&lon=-113.49&minElev=5");
    expect(passesUrl(53.5, -113.5, 20)).toBe("/api/passes?lat=53.5&lon=-113.5&minElev=20");
  });

  it("leaves the setting out when there is none, so the server uses its default", () => {
    expect(passesUrl("53.55", "-113.49")).toBe("/api/passes?lat=53.55&lon=-113.49");
    expect(passesUrl("53.55", "-113.49", null)).toBe("/api/passes?lat=53.55&lon=-113.49");
  });

  it("never sends an exact position, whoever calls it", () => {
    expect(passesUrl(53.546123456789, -113.493812345678, 10)).toBe("/api/passes?lat=53.55&lon=-113.49&minElev=10");
    expect(passesUrl("53.546123456789", "-113.493812345678")).toBe("/api/passes?lat=53.55&lon=-113.49");
  });

  it("is the only place in the source that writes the address", () => {
    const src = join(__dirname, "..", "..");
    const writers: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) {
          if (entry.name !== "__tests__" && entry.name !== "node_modules") walk(path);
        } else if (/\.tsx?$/.test(entry.name) && readFileSync(path, "utf8").includes("/api/passes?")) {
          writers.push(relative(src, path).split(sep).join("/"));
        }
      }
    };
    walk(src);
    expect(writers).toEqual(["lib/pass-settings.ts"]);
  });
});

describe("passDetailUrl", () => {
  const pass = { riseTime: 1798854300000, setTime: 1798854540000 };

  it("names the pass by the place and its rise and set times", () => {
    expect(passDetailUrl(53.6, -113.52, pass, 10)).toBe(
      "/api/passes/detail?lat=53.6&lon=-113.52&rise=1798854300000&set=1798854540000&minElev=10"
    );
    expect(passDetailUrl(53.6, -113.52, pass)).toBe(
      "/api/passes/detail?lat=53.6&lon=-113.52&rise=1798854300000&set=1798854540000"
    );
  });

  it("never sends an exact position", () => {
    expect(passDetailUrl(53.546123456789, -113.493812345678, pass)).toBe(
      "/api/passes/detail?lat=53.55&lon=-113.49&rise=1798854300000&set=1798854540000"
    );
  });
});
