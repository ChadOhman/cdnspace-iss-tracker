import { describe, it, expect } from "@jest/globals";
import { createReplayClock, jumpedTo, replayTimeMs, withMode, withSpeed } from "@/lib/replay-clock";

const T0 = Date.UTC(2026, 11, 20, 12, 0, 0);

describe("replay clock", () => {
  it("holds its time while LIVE", () => {
    const clock = createReplayClock(T0, 1000);
    expect(replayTimeMs(clock, 1000)).toBe(T0);
    expect(replayTimeMs(clock, 61_000)).toBe(T0);
  });

  it("is paused after a jump", () => {
    const clock = jumpedTo(T0, 5000);
    expect(clock.mode).toBe("SIM");
    expect(replayTimeMs(clock, 5000)).toBe(T0);
    expect(replayTimeMs(clock, 65_000)).toBe(T0);
  });

  it("advances at the playback speed", () => {
    const playing = withSpeed(jumpedTo(T0, 5000), 10, 5000);
    expect(replayTimeMs(playing, 6000)).toBe(T0 + 10_000);
    expect(replayTimeMs(playing, 5000 + 60_000)).toBe(T0 + 600_000);
  });

  it("changes speed without the time jumping", () => {
    let clock = withSpeed(jumpedTo(T0, 0), 1, 0);
    clock = withSpeed(clock, 100, 10_000); // 10 s played at 1x
    expect(replayTimeMs(clock, 10_000)).toBe(T0 + 10_000);
    expect(replayTimeMs(clock, 11_000)).toBe(T0 + 10_000 + 100_000);
    clock = withSpeed(clock, 0, 11_000); // pause
    expect(replayTimeMs(clock, 99_000)).toBe(T0 + 110_000);
  });

  it("freezes on return to LIVE and resumes from there", () => {
    let clock = withSpeed(jumpedTo(T0, 0), 10, 0);
    clock = withMode(clock, "LIVE", 2000); // 20 s of replay played
    expect(replayTimeMs(clock, 50_000)).toBe(T0 + 20_000);
    clock = withMode(clock, "SIM", 60_000);
    expect(replayTimeMs(clock, 60_000)).toBe(T0 + 20_000);
    expect(replayTimeMs(clock, 61_000)).toBe(T0 + 30_000);
  });
});
