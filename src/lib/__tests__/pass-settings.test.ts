/**
 * Tests for the pass prediction settings shared by every pass list.
 */

import { describe, it, expect } from "@jest/globals";
import { DEFAULT_MIN_ELEV, parseMinElev, passesUrl, readStoredMinElev } from "../pass-settings";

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

describe("passesUrl", () => {
  it("sends the visitor's setting", () => {
    expect(passesUrl("53.546", "-113.494", 5)).toBe("/api/passes?lat=53.546&lon=-113.494&minElev=5");
    expect(passesUrl(53.5, -113.5, 20)).toBe("/api/passes?lat=53.5&lon=-113.5&minElev=20");
  });

  it("leaves the setting out when there is none, so the server uses its default", () => {
    expect(passesUrl("53.546", "-113.494")).toBe("/api/passes?lat=53.546&lon=-113.494");
    expect(passesUrl("53.546", "-113.494", null)).toBe("/api/passes?lat=53.546&lon=-113.494");
  });
});
