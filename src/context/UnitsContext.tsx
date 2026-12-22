"use client";

import { createContext, useCallback, useContext, useState, useSyncExternalStore, type ReactNode } from "react";
import { DEFAULT_UNITS, readStoredUnits, storeUnits, subscribeUnits, type UnitSystem } from "@/lib/units-store";

export type { UnitSystem };

interface UnitsContextValue {
  units: UnitSystem;
  /** The reader's own choice. Saved in this browser for their next visit. */
  setUnits: (units: UnitSystem) => void;
  /**
   * Units for this page only, such as ones given in its address. Not saved.
   * `null` goes back to the reader's own choice.
   */
  setPageUnits: (units: UnitSystem | null) => void;
  /** Convert psi to display unit (kPa or psi) */
  pressure: (psi: number) => { value: number; unit: string };
  /** Convert lb/hr to display unit (kg/hr or lb/hr) */
  flowRate: (lbPerHr: number) => { value: number; unit: string };
  /** Convert km to display unit (km or mi) */
  distance: (km: number) => { value: number; unit: string };
  /** Convert km/h to display unit (km/h or mph) */
  speed: (kmh: number) => { value: number; unit: string };
  /** Temperature — Lightstreamer already sends °C */
  temperature: (celsius: number) => { value: number; unit: string };
}

const UnitsContext = createContext<UnitsContextValue | null>(null);

export function UnitsProvider({
  children,
  initialUnits = DEFAULT_UNITS,
}: {
  children: ReactNode;
  /** The units the server rendered in, from the reader's cookie. */
  initialUnits?: UnitSystem;
}) {
  // The saved choice. The first render, on the server and while the page
  // starts, uses what the server read from the cookie, so the two match.
  const saved = useSyncExternalStore(subscribeUnits, readStoredUnits, () => initialUnits);
  const [pageUnits, setPageUnits] = useState<UnitSystem | null>(null);
  const units = pageUnits ?? saved;

  const setUnits = useCallback((next: UnitSystem) => {
    setPageUnits(null);
    storeUnits(next);
  }, []);

  const pressure = (psi: number) =>
    units === "metric"
      ? { value: psi * 6.89476, unit: "kPa" }
      : { value: psi, unit: "psi" };

  const flowRate = (lbPerHr: number) =>
    units === "metric"
      ? { value: lbPerHr * 0.453592, unit: "kg/hr" }
      : { value: lbPerHr, unit: "lb/hr" };

  const distance = (km: number) =>
    units === "metric"
      ? { value: km, unit: "km" }
      : { value: km * 0.621371, unit: "mi" };

  const speed = (kmh: number) =>
    units === "metric"
      ? { value: kmh, unit: "km/h" }
      : { value: kmh * 0.621371, unit: "mph" };

  const temperature = (celsius: number) =>
    units === "metric"
      ? { value: celsius, unit: "°C" }
      : { value: celsius * 9 / 5 + 32, unit: "°F" };

  return (
    <UnitsContext.Provider value={{ units, setUnits, setPageUnits, pressure, flowRate, distance, speed, temperature }}>
      {children}
    </UnitsContext.Provider>
  );
}

export function useUnits() {
  const ctx = useContext(UnitsContext);
  if (!ctx) throw new Error("useUnits must be used within UnitsProvider");
  return ctx;
}
