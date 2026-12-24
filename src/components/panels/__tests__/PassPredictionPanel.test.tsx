/**
 * @jest-environment jsdom
 *
 * The pass panel asks the server once for each thing the reader changes.
 */
import { describe, it, expect, jest, beforeEach, afterEach } from "@jest/globals";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import PassPredictionPanel from "../PassPredictionPanel";

jest.mock("@/context/LocaleContext", () => ({
  useLocale: () => ({ locale: "en", setLocale: () => {}, t: (key: string) => key }),
}));
jest.mock("@/context/TimeContext", () => ({
  useTime: () => ({ mode: "LIVE" }),
}));

const PASS = {
  riseTime: Date.UTC(2030, 0, 1, 3, 0),
  riseAzimuth: 300,
  maxTime: Date.UTC(2030, 0, 1, 3, 3),
  maxElevation: 42,
  setTime: Date.UTC(2030, 0, 1, 3, 6),
  setAzimuth: 110,
  magnitude: -2,
  quality: "good",
};

/** Answers held back until the test releases them, in the order they were asked. */
let pending: { url: string; answer: (passes: unknown[]) => void }[];
let asked: string[];

function allowLocation(lat: number, lon: number) {
  Object.defineProperty(navigator, "geolocation", {
    configurable: true,
    value: {
      getCurrentPosition: (ok: (pos: unknown) => void) => ok({ coords: { latitude: lat, longitude: lon } }),
    },
  });
}

async function answerAll(passes: unknown[] = [PASS]) {
  await act(async () => {
    for (const request of pending.splice(0)) request.answer(passes);
  });
}

beforeEach(() => {
  pending = [];
  asked = [];
  window.localStorage.clear();
  allowLocation(53.546123456, -113.493812345);
  (globalThis as { fetch: unknown }).fetch = jest.fn((url: string) => {
    asked.push(url);
    return new Promise((resolve) => {
      pending.push({ url, answer: (passes) => resolve({ ok: true, json: async () => passes }) });
    });
  });
});

afterEach(() => {
  cleanup();
});

describe("PassPredictionPanel", () => {
  it("asks once when the location is allowed", async () => {
    render(<PassPredictionPanel />);
    expect(asked).toEqual([]);

    fireEvent.click(screen.getByText("passes.useMyLocation"));
    await waitFor(() => expect(asked.length).toBeGreaterThan(0));
    await answerAll();

    expect(asked).toEqual(["/api/passes?lat=53.55&lon=-113.49&minElev=10"]);
    expect(screen.getByText("42°")).toBeTruthy();
  });

  it("asks once more when the minimum elevation changes", async () => {
    render(<PassPredictionPanel />);
    fireEvent.click(screen.getByText("passes.useMyLocation"));
    await waitFor(() => expect(asked.length).toBe(1));
    await answerAll();

    fireEvent.click(screen.getByText("20°"));
    await waitFor(() => expect(asked.length).toBeGreaterThan(1));
    await answerAll();

    expect(asked).toEqual([
      "/api/passes?lat=53.55&lon=-113.49&minElev=10",
      "/api/passes?lat=53.55&lon=-113.49&minElev=20",
    ]);
    expect(window.localStorage.getItem("passPredictor.minElev")).toBe("20");
  });

  it("asks once more when the location is changed, even to the same place", async () => {
    render(<PassPredictionPanel />);
    fireEvent.click(screen.getByText("passes.useMyLocation"));
    await waitFor(() => expect(asked.length).toBe(1));
    await answerAll();

    fireEvent.click(screen.getByText("passes.change"));
    await waitFor(() => expect(asked.length).toBeGreaterThan(1));
    await answerAll();

    expect(asked.length).toBe(2);
  });

  it("uses the saved minimum elevation for the first request", async () => {
    window.localStorage.setItem("passPredictor.minElev", "5");
    render(<PassPredictionPanel />);
    fireEvent.click(screen.getByText("passes.useMyLocation"));
    await waitFor(() => expect(asked.length).toBe(1));
    await answerAll();

    expect(asked).toEqual(["/api/passes?lat=53.55&lon=-113.49&minElev=5"]);
  });

  it("shows the answer to the latest request when an older one arrives late", async () => {
    render(<PassPredictionPanel />);
    fireEvent.click(screen.getByText("passes.useMyLocation"));
    await waitFor(() => expect(asked.length).toBe(1));
    await answerAll();

    fireEvent.click(screen.getByText("5°"));
    await waitFor(() => expect(asked.length).toBe(2));
    fireEvent.click(screen.getByText("20°"));
    await waitFor(() => expect(asked.length).toBe(3));

    const [forFive, forTwenty] = pending.splice(0);
    await act(async () => forTwenty.answer([{ ...PASS, maxElevation: 77 }]));
    await act(async () => forFive.answer([{ ...PASS, maxElevation: 11 }]));

    expect(screen.getByText("77°")).toBeTruthy();
    expect(screen.queryByText("11°")).toBeNull();
  });
});
