import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  getSecretBackend,
  providerKeyConfigured,
  setProviderApiKey,
} from "@/lib/secrets";
import { parseJsonBody } from "@/lib/wire-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const secretsRequestSchema = z.object({
  providerId: z.enum(["local", "api"]),
  apiKey: z.string().max(4096),
});

export async function GET() {
  return NextResponse.json({
    backend: getSecretBackend(),
    providers: {
      local: providerKeyConfigured("local"),
      api: providerKeyConfigured("api"),
    },
  });
}

export async function POST(req: NextRequest) {
  const parsed = await parseJsonBody(req, secretsRequestSchema);
  if (!parsed.ok) return parsed.response;
  const { providerId, apiKey } = parsed.data;
  const configured = setProviderApiKey(providerId, apiKey);
  return NextResponse.json({
    ok: true,
    backend: getSecretBackend(),
    providerId,
    configured,
  });
}
