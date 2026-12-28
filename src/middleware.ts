import { NextRequest, NextResponse } from "next/server";
import {
  SESSION_COOKIE_NAME,
  hasValidSessionToken,
  isLoopbackHostname,
  timingSafeTokenEqual,
  getConfiguredSessionToken,
} from "@/lib/auth";

function extractHostname(hostHeader: string): string {
  const trimmed = hostHeader.trim().toLowerCase();
  if (!trimmed) return "";
  if (trimmed.startsWith("[")) {
    const end = trimmed.indexOf("]");
    return end === -1 ? "" : trimmed.slice(0, end + 1);
  }
  return trimmed.split(":")[0] ?? "";
}

function headerReader(req: NextRequest) {
  return (name: string) => req.headers.get(name);
}

export function middleware(req: NextRequest) {
  const host = req.headers.get("host") || "";
  const hostname = extractHostname(host);
  const loopback = isLoopbackHostname(hostname);
  const configuredToken = getConfiguredSessionToken();

  if (!loopback && req.nextUrl.pathname === "/api/telemetry" && req.method !== "GET") {
    return NextResponse.json({error:"Change analytics on the local device."}, {status:403});
  }

  // Pairing bootstrap: visiting /?token=<session-token> stores an httpOnly
  // cookie and redirects to the clean URL. API requests require the cookie
  // (or x-mellon-token / Authorization: Bearer header).
  if (req.nextUrl.pathname === "/" && configuredToken) {
    const supplied = req.nextUrl.searchParams.get("token") || "";
    if (supplied && timingSafeTokenEqual(supplied, configuredToken)) {
      const cleanUrl = req.nextUrl.clone();
      cleanUrl.searchParams.delete("token");
      const response = NextResponse.redirect(cleanUrl);
      response.cookies.set(SESSION_COOKIE_NAME, supplied, {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        secure: cleanUrl.protocol === "https:",
      });
      return response;
    }
  }

  if (req.nextUrl.pathname === "/") {
    return NextResponse.next();
  }

  if (!hostname) {
    return NextResponse.json({ error: "Forbidden: missing Host header." }, { status: 403 });
  }

  const secFetchSite = req.headers.get("sec-fetch-site");
  if (secFetchSite && secFetchSite === "cross-site") {
    return NextResponse.json(
      { error: "Forbidden: cross-site API requests are blocked." },
      { status: 403 },
    );
  }

  if (!loopback) {
    // Non-loopback = remote mode. It is only allowed when a session/pairing
    // token is configured and supplied, and Origin matches the request host.
    if (!configuredToken) {
      return NextResponse.json(
        { error: "Forbidden: API only accepts loopback Host headers." },
        { status: 403 },
      );
    }
    if (!hasValidSessionToken(headerReader(req))) {
      return NextResponse.json(
        { error: "Unauthorized: remote access requires a valid session token." },
        { status: 401 },
      );
    }
  }

  const origin = req.headers.get("origin");
  if (origin) {
    try {
      const originUrl = new URL(origin);
      const originHost = originUrl.host.toLowerCase();
      const requestHost = host.trim().toLowerCase();
      const protocolOk = originUrl.protocol === "http:" || originUrl.protocol === "https:";
      const originHostOk = loopback
        ? isLoopbackHostname(originUrl.hostname.toLowerCase())
        : true;
      if (!protocolOk || !originHostOk || originHost !== requestHost) {
        return NextResponse.json(
          { error: "Forbidden: cross-origin API requests are blocked." },
          { status: 403 },
        );
      }
    } catch {
      return NextResponse.json({ error: "Forbidden: invalid Origin header." }, { status: 403 });
    }
  }

  if (configuredToken && !hasValidSessionToken(headerReader(req))) {
    return NextResponse.json(
      { error: "Unauthorized: missing or invalid session token." },
      { status: 401 },
    );
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/api/:path*", "/"],
};
