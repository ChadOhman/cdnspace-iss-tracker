import { describe, it, expect, jest, beforeEach, afterEach } from "@jest/globals";
import { createTleArchiver, type SaveTle } from "../tle-archive";
import { tleEpochToMs } from "../tle-poller";

// Real element sets captured 2026-12-21.
const NORAD = {
  line1: "1 25544U 98067A   26354.80248596  .00003030  00000-0  61201-4 0  9992",
  line2: "2 25544  51.6321  96.4588 0006895 150.0174 210.1211 15.49933219600680",
};
const NEWER = {
  line1: "1 25544U 98067A   26355.12345678  .00003030  00000-0  61201-4 0  9993",
  line2: "2 25544  51.6321  94.8312 0006895 151.0174 110.1211 15.49933219600730",
};
const FUTURE_SEGMENT = {
  line1: "1 25544C 98067A   27002.25486111 -.00067307  00000+0 -11719-2 0   603",
  line2: "2 25544  51.6333  34.7571 0006525 194.1908 217.0011 15.50111070    14",
};
const NOW = Date.UTC(2026, 11, 21, 14, 0, 0);

describe("createTleArchiver", () => {
  let errorSpy: ReturnType<typeof jest.spyOn>;
  beforeEach(() => {
    errorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    errorSpy.mockRestore();
  });

  it("stores a new element set with when it was fetched and its epoch", async () => {
    const save = jest.fn<SaveTle>().mockResolvedValue(undefined);
    const archive = createTleArchiver(save, () => NOW);

    expect(await archive(NORAD)).toBe(true);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith(NORAD, NOW, tleEpochToMs(NORAD.line1));
  });

  it("does not store the same set again, and stores the next new one", async () => {
    const save = jest.fn<SaveTle>().mockResolvedValue(undefined);
    const archive = createTleArchiver(save, () => NOW);

    await archive(NORAD);
    expect(await archive({ ...NORAD })).toBe(false);
    expect(save).toHaveBeenCalledTimes(1);

    expect(await archive(NEWER)).toBe(true);
    expect(save).toHaveBeenCalledTimes(2);
  });

  it("does not store a set with an unusable epoch", async () => {
    const save = jest.fn<SaveTle>().mockResolvedValue(undefined);
    const archive = createTleArchiver(save, () => NOW);

    expect(await archive(FUTURE_SEGMENT)).toBe(false);
    expect(await archive(null)).toBe(false);
    expect(save).not.toHaveBeenCalled();
  });

  it("tries again at the next poll after a failed save", async () => {
    const save = jest
      .fn<SaveTle>()
      .mockRejectedValueOnce(new Error("database is down"))
      .mockResolvedValue(undefined);
    const archive = createTleArchiver(save, () => NOW);

    expect(await archive(NORAD)).toBe(false);
    expect(await archive(NORAD)).toBe(true);
    expect(save).toHaveBeenCalledTimes(2);
  });
});
