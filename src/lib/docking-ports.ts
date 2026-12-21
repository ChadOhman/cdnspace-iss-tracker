/**
 * ISS docking/berthing port names. Spelled exactly as the Corquaid docking
 * feed spells them, so feed ports, manual overrides and the panel's
 * empty-port list all match.
 */

/** Docking ports shown in the Docking Ports panel (occupied or empty). */
export const DOCKING_PORTS = [
  { name: "Harmony forward", segment: "US" },
  { name: "Harmony zenith", segment: "US" },
  { name: "Harmony nadir", segment: "US" },
  { name: "Zvezda aft", segment: "RU" },
  { name: "Rassvet nadir", segment: "RU" },
  { name: "Poisk zenith", segment: "RU" },
  { name: "Prichal nadir", segment: "RU" },
] as const;

/**
 * Ports an admin override may name: the docking ports plus berthing ports
 * (Canadarm2-captured vehicles such as Cygnus), which the feed also reports.
 */
export const OVERRIDE_PORTS: readonly string[] = [
  ...DOCKING_PORTS.map((p) => p.name),
  "Unity nadir",
];

export function isKnownPort(port: string): boolean {
  const p = port.trim().toLowerCase();
  return OVERRIDE_PORTS.some((known) => known.toLowerCase() === p);
}

/** Canonical spelling of a known port (case-insensitive match), or null. */
export function canonicalPort(port: string): string | null {
  const p = port.trim().toLowerCase();
  return OVERRIDE_PORTS.find((known) => known.toLowerCase() === p) ?? null;
}
