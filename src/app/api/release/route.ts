import { NextRequest, NextResponse } from "next/server";
import { readReleaseInfo } from "@/lib/changelog";
import { parseQuery } from "@/lib/wire-server";
import { releaseQuerySchema } from "@/lib/wire";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function compareSemver(a: string, b: string): number {
  const pa = a.replace(/^v/, "").split("-")[0].split(".").map((n) => Number(n) || 0);
  const pb = b.replace(/^v/, "").split("-")[0].split(".").map((n) => Number(n) || 0);
  for (let i = 0; i < 3; i++) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

export async function GET(req: NextRequest) {
  const parsedQuery = parseQuery(req, releaseQuerySchema);
  if (!parsedQuery.ok) return parsedQuery.response;
  const info = readReleaseInfo();
  const shouldCheck = parsedQuery.data.check === "1";

  if (!shouldCheck) {
    return NextResponse.json(info, {
      headers: { "Cache-Control": "no-store" },
    });
  }

  let update: {
    checked: boolean;
    hasUpdate: boolean;
    latestVersion?: string;
    url?: string;
    error?: string;
  } = { checked: true, hasUpdate: false };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);
  try {
    const res = await fetch("https://api.github.com/repos/sarvkk/mellon/releases/latest", {
      signal: controller.signal,
      headers: {
        Accept: "application/vnd.github+json",
        "User-Agent": "Mellon-Learning-Workbench",
      },
      cache: "no-store",
    });
    if (res.status === 404) {
      update = { checked: true, hasUpdate: false, latestVersion: info.version };
    } else if (!res.ok) {
      update = { checked: false, hasUpdate: false, error: `HTTP ${res.status}` };
    } else {
      const data = (await res.json()) as { tag_name?: string; html_url?: string };
      const latest = (data.tag_name || "").replace(/^v/, "");
      update = {
        checked: true,
        hasUpdate: Boolean(latest) && compareSemver(latest, info.version) > 0,
        latestVersion: latest || info.version,
        url: data.html_url,
      };
    }
  } catch {
    update = { checked: false, hasUpdate: false, error: "Could not reach GitHub Releases" };
  } finally {
    clearTimeout(timer);
  }

  return NextResponse.json(
    { ...info, update },
    { headers: { "Cache-Control": "no-store" } },
  );
}
