/**
 * Writing and reading the text of a cookie, for the reader's saved choices.
 *
 * The choices are kept in the browser's storage, where the server cannot see
 * them. Each is also mirrored into a cookie, which the browser sends with the
 * request, so the server can render the page the way the reader left it.
 */

/** One year. Browsers may keep a cookie set by a page for less. */
export const COOKIE_MAX_AGE_SECONDS = 365 * 24 * 60 * 60;

/** The text to assign to `document.cookie` to save one value for the whole site. */
export function cookieString(name: string, value: string, { secure }: { secure: boolean }): string {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    "Path=/",
    `Max-Age=${COOKIE_MAX_AGE_SECONDS}`,
    "SameSite=Lax",
  ];
  if (secure) parts.push("Secure");
  return parts.join("; ");
}

/** The text to assign to `document.cookie` to remove a cookie saved with `cookieString`. */
export function expiredCookieString(name: string, { secure }: { secure: boolean }): string {
  const parts = [`${name}=`, "Path=/", "Max-Age=0", "SameSite=Lax"];
  if (secure) parts.push("Secure");
  return parts.join("; ");
}

/** One cookie's value out of `document.cookie`, or null when it is not there. */
export function readCookie(cookies: string | null | undefined, name: string): string | null {
  if (!cookies) return null;
  for (const part of cookies.split(";")) {
    const eq = part.indexOf("=");
    if (eq === -1 || part.slice(0, eq).trim() !== name) continue;
    return decodeCookieValue(part.slice(eq + 1).trim());
  }
  return null;
}

/** A cookie value as it was written. A value that cannot be decoded is returned as it is. */
export function decodeCookieValue(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}
