import { readCodexQuota } from "@/lib/acp/usage-store";

export const dynamic = "force-dynamic";

export async function GET() {
  const quota = await readCodexQuota();
  return Response.json(quota?.bars ?? [], { headers: { "Cache-Control": "no-store" } });
}
