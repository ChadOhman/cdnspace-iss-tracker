/**
 * The name of the reader's time zone, for the label beside a local clock.
 *
 * Only the browser knows the zone. For a reader who chose local time its
 * name is kept in a cookie, so the server can write the same label the
 * browser will. Readers on UTC have no such cookie: it is removed when a
 * reader goes back to UTC.
 */

import { cookieString, decodeCookieValue, expiredCookieString, readCookie } from "./cookie-text";

export const ZONE_COOKIE = "pref_zone";

/** Shown when the zone is not known. */
const UNKNOWN_ZONE_LABEL = "Local";

/**
 * A stored zone name, such as America/Edmonton. It is only ever shown as a
 * label, so this checks its shape, not whether the zone exists. Anything else
 * gives null.
 */
export function parseZone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const zone = decodeCookieValue(raw.trim());
  if (zone.length > 64) return null;
  return /^[A-Za-z][A-Za-z0-9_+-]*(\/[A-Za-z0-9_+-]+){0,2}$/.test(zone) ? zone : null;
}

/** The label for a zone: its last part, as a place name. America/Rankin_Inlet gives "Rankin Inlet". */
export function zoneLabel(zone: string | null | undefined): string {
  if (!zone) return UNKNOWN_ZONE_LABEL;
  return zone.split("/").pop()?.replace(/_/g, " ") || UNKNOWN_ZONE_LABEL;
}

/** The zone this browser is set to, or null where there is no browser or it does not say. */
export function browserZone(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return parseZone(Intl.DateTimeFormat().resolvedOptions().timeZone);
  } catch {
    return null;
  }
}

/** Keep the browser's zone in its cookie. Called only for a reader on local time. */
export function rememberZone(): void {
  if (typeof window === "undefined") return;
  const zone = browserZone();
  if (zone === null) return;
  try {
    if (readCookie(window.document.cookie, ZONE_COOKIE) === zone) return;
    window.document.cookie = cookieString(ZONE_COOKIE, zone, {
      secure: window.location.protocol === "https:",
    });
  } catch {
    // No cookie; the server writes "Local" and the page corrects it after loading.
  }
}

/** Remove the zone cookie. Called for a reader on UTC, whose clock needs no zone. */
export function forgetZone(): void {
  if (typeof window === "undefined") return;
  try {
    if (readCookie(window.document.cookie, ZONE_COOKIE) === null) return;
    window.document.cookie = expiredCookieString(ZONE_COOKIE, {
      secure: window.location.protocol === "https:",
    });
  } catch {
    // Cookies are blocked, so there is none to remove.
  }
}
