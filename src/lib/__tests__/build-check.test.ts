import { describe, it, expect } from "@jest/globals";
import {
  MAX_RELOADS_PER_BUILD,
  nextBuildReload,
  parseReloadRecord,
  serverBuildId,
  type ReloadRecord,
} from "../build-check";

describe("serverBuildId", () => {
  it("reads the build id from the answer", () => {
    expect(serverBuildId({ buildId: "ef41328" })).toBe("ef41328");
    expect(serverBuildId({ buildId: " ef41328 " })).toBe("ef41328");
  });

  it("finds nothing in an answer that is not a build answer", () => {
    expect(serverBuildId(null)).toBeNull();
    expect(serverBuildId(undefined)).toBeNull();
    expect(serverBuildId("ef41328")).toBeNull();
    expect(serverBuildId([])).toBeNull();
    expect(serverBuildId({})).toBeNull();
    expect(serverBuildId({ error: "Bad Gateway" })).toBeNull();
    expect(serverBuildId({ buildId: 42 })).toBeNull();
    expect(serverBuildId({ buildId: "" })).toBeNull();
    expect(serverBuildId({ buildId: "   " })).toBeNull();
  });

  it("does not trust the placeholder for a build that could not be named", () => {
    expect(serverBuildId({ buildId: "unknown" })).toBeNull();
  });
});

describe("nextBuildReload", () => {
  const base = { clientBuildId: "aaa1111", ok: true, previous: null };

  it("reloads when the server runs a different build", () => {
    expect(nextBuildReload({ ...base, body: { buildId: "bbb2222" } })).toEqual({
      buildId: "bbb2222",
      count: 1,
    });
  });

  it("stays when both sides run the same build", () => {
    expect(nextBuildReload({ ...base, body: { buildId: "aaa1111" } })).toBeNull();
  });

  it("stays when the page does not know its own build", () => {
    expect(
      nextBuildReload({ ...base, clientBuildId: "", body: { buildId: "bbb2222" } })
    ).toBeNull();
  });

  it("stays when the server answers with an error, whatever the body says", () => {
    expect(nextBuildReload({ ...base, ok: false, body: { buildId: "bbb2222" } })).toBeNull();
    expect(nextBuildReload({ ...base, ok: false, body: { error: "Bad Gateway" } })).toBeNull();
    expect(nextBuildReload({ ...base, ok: false, body: null })).toBeNull();
  });

  it("stays when the answer carries no usable build id", () => {
    expect(nextBuildReload({ ...base, body: null })).toBeNull();
    expect(nextBuildReload({ ...base, body: {} })).toBeNull();
    expect(nextBuildReload({ ...base, body: { buildId: "" } })).toBeNull();
    expect(nextBuildReload({ ...base, body: { buildId: "unknown" } })).toBeNull();
    expect(nextBuildReload({ ...base, body: "<html>502 Bad Gateway</html>" })).toBeNull();
  });

  it("counts repeat reloads for the same build and then stops", () => {
    let previous: ReloadRecord | null = null;
    for (let attempt = 1; attempt <= MAX_RELOADS_PER_BUILD; attempt++) {
      previous = nextBuildReload({ ...base, body: { buildId: "bbb2222" }, previous });
      expect(previous).toEqual({ buildId: "bbb2222", count: attempt });
    }
    expect(nextBuildReload({ ...base, body: { buildId: "bbb2222" }, previous })).toBeNull();
  });

  it("starts counting again when a newer build appears", () => {
    const spent = { buildId: "bbb2222", count: MAX_RELOADS_PER_BUILD };
    expect(
      nextBuildReload({ ...base, body: { buildId: "ccc3333" }, previous: spent })
    ).toEqual({ buildId: "ccc3333", count: 1 });
  });

  it("still reloads after a rollback to the build before", () => {
    const previous = { buildId: "bbb2222", count: 1 };
    expect(
      nextBuildReload({
        clientBuildId: "bbb2222",
        ok: true,
        body: { buildId: "aaa1111" },
        previous,
      })
    ).toEqual({ buildId: "aaa1111", count: 1 });
  });
});

describe("parseReloadRecord", () => {
  it("reads back what was stored", () => {
    const record = { buildId: "bbb2222", count: 2 };
    expect(parseReloadRecord(JSON.stringify(record))).toEqual(record);
  });

  it("treats anything else as no record", () => {
    expect(parseReloadRecord(null)).toBeNull();
    expect(parseReloadRecord("")).toBeNull();
    expect(parseReloadRecord("not json")).toBeNull();
    expect(parseReloadRecord("null")).toBeNull();
    expect(parseReloadRecord("[]")).toBeNull();
    expect(parseReloadRecord('{"buildId":"bbb2222"}')).toBeNull();
    expect(parseReloadRecord('{"buildId":"","count":1}')).toBeNull();
    expect(parseReloadRecord('{"buildId":"bbb2222","count":0}')).toBeNull();
    expect(parseReloadRecord('{"buildId":"bbb2222","count":1.5}')).toBeNull();
    expect(parseReloadRecord('{"buildId":7,"count":1}')).toBeNull();
  });
});
