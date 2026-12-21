/**
 * Format an orbit (revolution) count for display. The propagator reports 0
 * when the count is unknown, which renders as a dash rather than "#0".
 */
export function formatOrbitNumber(revolutionNumber: number | null | undefined): string {
  if (!revolutionNumber || revolutionNumber <= 0) return "\u2014";
  return revolutionNumber.toLocaleString("en-US");
}
