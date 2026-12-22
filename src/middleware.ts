import { NextRequest, NextResponse } from "next/server";

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

function extractHostname(hostHeader: string): string {
  const trimmed = hostHeader.trim().toLowerCase();
  if (!trimmed) return "";
  if (trimmed.startsWith("[")) {
    const end = trimmed.indexOf("]");
    return end === -1 ? "" : trimmed.slice(0, end + 1);
  }
  return trimmed.split(":")[0] ?? "";
}

function isLoopbackHostHeader(hostHeader: string | null): boolean {
  if (!hostHeader) return false;
  return LOOPBACK_HOSTS.has(extractHostname(hostHeader));
}

export function middleware(req: NextRequest) {
  const host = req.headers.get("host");
  if (!isLoopbackHostHeader(host)) {
    return NextResponse.json(
      { error: "Forbidden: API only accepts loopback Host headers." },
      { status: 403 },
    );
  }

  const secFetchSite = req.headers.get("sec-fetch-site");
  if (secFetchSite && secFetchSite === "cross-site") {
    return NextResponse.json(
      { error: "Forbidden: cross-site API requests are blocked." },
      { status: 403 },
    );
  }

  const origin = req.headers.get("origin");
  if (origin) {
    try {
      const originUrl = new URL(origin);
      const originHost = originUrl.host.toLowerCase();
      const requestHost = (host || "").trim().toLowerCase();
      if (
        (originUrl.protocol !== "http:" && originUrl.protocol !== "https:") ||
        !LOOPBACK_HOSTS.has(originUrl.hostname.toLowerCase()) ||
        originHost !== requestHost
      ) {
        return NextResponse.json(
          { error: "Forbidden: cross-origin API requests are blocked." },
          { status: 403 },
        );
      }
    } catch {
      return NextResponse.json(
        { error: "Forbidden: invalid Origin header." },
        { status: 403 },
      );
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/api/:path*"],
};
