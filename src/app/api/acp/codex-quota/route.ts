import { readCodexQuota } from "@/lib/acp/usage-store";
import { serverError } from "@/lib/wire-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const quota = await readCodexQuota();
    return Response.json(quota?.bars ?? [], { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return serverError(err, "Failed to read Codex quota.");
  }
}
