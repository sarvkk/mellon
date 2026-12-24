import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { detectInstalledAcpAgents } from "@/lib/acp/manager";
import { buildDiagnosticsSnapshot, formatDiagnosticsText } from "@/lib/diagnostics";
import { appendLog } from "@/lib/logger";
import { parseJsonBody } from "@/lib/wire-server";
import packageJson from "../../../../package.json";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const clientLogSchema = z.object({
  level: z.enum(["debug", "info", "warn", "error"]).default("info"),
  message: z.string().max(4000),
  meta: z.record(z.string(), z.unknown()).optional(),
});

export async function GET() {
  let agents = [] as Awaited<ReturnType<typeof detectInstalledAcpAgents>>;
  try {
    agents = await detectInstalledAcpAgents();
  } catch {
    // keep diagnostics available even if probing fails
  }
  const snapshot = buildDiagnosticsSnapshot({
    version: packageJson.version,
    agents,
  });
  return NextResponse.json({
    snapshot,
    text: formatDiagnosticsText(snapshot),
  });
}

export async function POST(req: NextRequest) {
  const parsed = await parseJsonBody(req, clientLogSchema);
  if (!parsed.ok) return parsed.response;
  appendLog(parsed.data.level, "client", parsed.data.message, parsed.data.meta);
  return NextResponse.json({ ok: true });
}
