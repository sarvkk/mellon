export const SESSION_COOKIE_NAME = "mellon_session";
export const SESSION_HEADER_NAME = "x-mellon-token";

export type HeaderReader = (name: string) => string | null | undefined;

/** Optional per-launch session token. Empty disables token enforcement. */
export function getConfiguredSessionToken(): string {
  return (process.env.MELLON_SESSION_TOKEN || "").trim();
}

export function timingSafeTokenEqual(provided: string, expected: string): boolean {
  if (!provided || !expected) return false;
  const encoder = new TextEncoder();
  const a = encoder.encode(provided);
  const b = encoder.encode(expected);
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

export function readCookieValue(
  cookieHeader: string | null | undefined,
  name: string,
): string {
  if (!cookieHeader) return "";
  for (const part of cookieHeader.split(";")) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    const key = part.slice(0, eq).trim();
    if (key !== name) continue;
    try {
      return decodeURIComponent(part.slice(eq + 1).trim());
    } catch {
      return part.slice(eq + 1).trim();
    }
  }
  return "";
}

export function extractSessionToken(readHeader: HeaderReader): string {
  const headerToken = readHeader(SESSION_HEADER_NAME);
  if (headerToken && headerToken.trim()) return headerToken.trim();
  const authorization = readHeader("authorization");
  if (authorization && authorization.toLowerCase().startsWith("bearer ")) {
    return authorization.slice(7).trim();
  }
  return readCookieValue(readHeader("cookie"), SESSION_COOKIE_NAME);
}

/** True when no token is configured, or the request carries a matching token. */
export function hasValidSessionToken(readHeader: HeaderReader): boolean {
  const expected = getConfiguredSessionToken();
  if (!expected) return true;
  return timingSafeTokenEqual(extractSessionToken(readHeader), expected);
}

export function isLoopbackHostname(hostname: string): boolean {
  const normalized = hostname.trim().toLowerCase();
  return (
    normalized === "localhost" ||
    normalized === "127.0.0.1" ||
    normalized === "::1" ||
    normalized === "[::1]"
  );
}
