/**
 * @jest-environment jsdom
 *
 * The window that opens from a pass in the list.
 */
import { describe, it, expect, jest, beforeEach, afterEach } from "@jest/globals";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import PassDetailModal from "../PassDetailModal";
import type { PassDetail, PassPrediction, PassSample } from "@/lib/types";

jest.mock("@/context/UnitsContext", () => ({
  useUnits: () => ({ distance: (km: number) => ({ value: km, unit: "km" }) }),
}));

const RISE = Date.UTC(2030, 0, 1, 3, 0, 0);

const PASS: PassPrediction = {
  riseTime: RISE,
  riseAzimuth: 227,
  maxTime: RISE + 120_000,
  maxElevation: 45,
  setTime: RISE + 240_000,
  setAzimuth: 102,
  magnitude: -1,
  quality: "fair",
  visibility: "visible",
};

const sample = (offsetS: number, az: number, el: number, rangeKm: number, sunlit = true): PassSample => ({
  t: RISE + offsetS * 1000,
  az,
  el,
  rangeKm,
  sunlit,
});

function detailWith(overrides: Partial<PassDetail> = {}): PassDetail {
  const samples = [
    sample(-90, 231, 0.4, 2300),
    sample(0, 227, 10.2, 1500),
    sample(120, 165, 45.3, 580),
    sample(240, 102, 10.1, 1490),
    sample(330, 98, 0.3, 2290),
  ];
  return {
    samples,
    stepSeconds: 5,
    minElevation: 10,
    start: samples[1],
    peak: samples[2],
    end: samples[3],
    shadowEntry: null,
    shadowExit: null,
    sunElevation: -23.4,
    sky: "dark",
    visibility: "visible",
    tleEpoch: Date.UTC(2029, 11, 31, 18, 0),
    ...overrides,
  };
}

/** The answer is held back until the test gives it. */
let pending: { url: string; answer: (status: number, body?: unknown) => void }[];

async function answer(status: number, body?: unknown) {
  await act(async () => {
    for (const request of pending.splice(0)) request.answer(status, body);
  });
}

beforeEach(() => {
  pending = [];
  (globalThis as { fetch: unknown }).fetch = jest.fn((url: string) => {
    return new Promise((resolve) => {
      pending.push({
        url,
        answer: (status, body) => resolve({ ok: status === 200, status, json: async () => body }),
      });
    });
  });
});

afterEach(() => {
  cleanup();
});

const OBSERVER = { lat: 53.546123456, lon: -113.493812345 };

describe("PassDetailModal", () => {
  it("stays closed, and asks for nothing, with no pass", () => {
    render(<PassDetailModal pass={null} observer={OBSERVER} minElev={10} onClose={() => {}} />);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(pending).toHaveLength(0);
  });

  it("asks for the pass by a rounded place, and shows the list's figures while it waits", () => {
    render(<PassDetailModal pass={PASS} observer={OBSERVER} minElev={10} onClose={() => {}} />);
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(pending.map((p) => p.url)).toEqual([
      `/api/passes/detail?lat=53.55&lon=-113.49&rise=${RISE}&set=${RISE + 240_000}&minElev=10`,
    ]);
    expect(screen.getByText("Rises above 10°")).toBeTruthy();
    expect(screen.getByText("Highest point")).toBeTruthy();
    expect(screen.getByText("45°")).toBeTruthy();
    expect(screen.queryByRole("img")).toBeNull();
  });

  it("shows the verdict, the sky chart and every step of the pass once it has them", async () => {
    render(<PassDetailModal pass={PASS} observer={OBSERVER} minElev={10} onClose={() => {}} />);
    await answer(200, detailWith());
    expect(screen.getByText("VISIBLE BY EYE")).toBeTruthy();
    expect(screen.getByText(/in sunlight for the whole pass/)).toBeTruthy();
    expect(screen.getByRole("img").getAttribute("aria-label")).toContain("peaks 45° up in the SSE");
    for (const label of ["Clears the horizon", "Rises above 10°", "Highest point", "Drops below 10°", "Reaches the horizon"]) {
      expect(screen.getByText(label)).toBeTruthy();
    }
    expect(screen.getByText("45° up · 165° SSE · 580 km")).toBeTruthy();
    expect(screen.getByText("ABOVE HORIZON")).toBeTruthy();
    expect(screen.getByText("7m 00s")).toBeTruthy();
    expect(screen.getByText("dark sky")).toBeTruthy();
  });

  it("says why a pass in Earth's shadow cannot be seen", async () => {
    render(<PassDetailModal pass={PASS} observer={OBSERVER} minElev={10} onClose={() => {}} />);
    await answer(200, detailWith({ visibility: "shadow" }));
    expect(screen.getByText("NOT VISIBLE BY EYE")).toBeTruthy();
    expect(screen.getByText(/in Earth's shadow for the whole pass/)).toBeTruthy();
  });

  it("does not say the whole pass is dark when the station is lit below the listed part", async () => {
    const detail = detailWith({ visibility: "shadow" });
    for (const s of detail.samples.slice(1)) s.sunlit = false;
    detail.shadowEntry = detail.samples[1];
    render(<PassDetailModal pass={PASS} observer={OBSERVER} minElev={10} onClose={() => {}} />);
    await answer(200, detail);
    expect(screen.getByText(/in Earth's shadow all the time it is above 10°/)).toBeTruthy();
  });

  it("says why a daytime pass cannot be seen", async () => {
    render(<PassDetailModal pass={PASS} observer={OBSERVER} minElev={10} onClose={() => {}} />);
    await answer(200, detailWith({ visibility: "daylight", sky: "daylight", sunElevation: 12.2 }));
    expect(screen.getByText("NOT VISIBLE BY EYE")).toBeTruthy();
    expect(screen.getByText(/12° above the horizon/)).toBeTruthy();
  });

  it("puts a crossing into Earth's shadow in the verdict and in the steps", async () => {
    const detail = detailWith();
    const fade = sample(180, 120, 30.2, 800, false);
    detail.samples.splice(3, 0, fade);
    for (const s of detail.samples.slice(4)) s.sunlit = false;
    detail.shadowEntry = fade;
    render(<PassDetailModal pass={PASS} observer={OBSERVER} minElev={10} onClose={() => {}} />);
    await answer(200, detail);
    expect(screen.getByText(/It fades out at .*30° up in the ESE/)).toBeTruthy();
    // Lit at 10° and at the 45° peak, then dark: two of the four listed samples.
    expect(screen.getByText(/in sunlight for 10s of the pass\./)).toBeTruthy();
    const steps = screen.getAllByRole("listitem").map((li) => li.textContent ?? "");
    const at = (label: string) => steps.findIndex((text) => text.startsWith(label));
    expect(at("Highest point")).toBeLessThan(at("Enters Earth's shadow"));
    expect(at("Enters Earth's shadow")).toBeLessThan(at("Drops below 10°"));
  });

  it("keeps the list's figures and says so when the detail cannot be had", async () => {
    render(<PassDetailModal pass={PASS} observer={OBSERVER} minElev={10} onClose={() => {}} />);
    await answer(503);
    expect(screen.getByText(/could not be loaded \(HTTP 503\)/)).toBeTruthy();
    expect(screen.getByText("Highest point")).toBeTruthy();
  });

  it("closes from the button and from Escape", () => {
    const onClose = jest.fn();
    render(<PassDetailModal pass={PASS} observer={OBSERVER} minElev={10} onClose={onClose} />);
    fireEvent.click(screen.getByLabelText("Close"));
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
