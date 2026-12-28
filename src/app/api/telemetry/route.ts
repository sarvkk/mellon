import { consent, disabled, setConsent } from "@/lib/telemetry";

export const dynamic = "force-dynamic";
export function GET() {
  return Response.json({ enabled: consent(), disabled: disabled(process.env) });
}

export async function POST(request: Request) {
  if (request.headers.get("content-type") !== "application/json")
    return new Response(null, { status: 415 });
  const data = await request.json().catch(() => null);
  if (typeof data?.enabled !== "boolean" || Object.keys(data).length !== 1)
    return new Response(null, { status: 400 });
  try {
    setConsent(data.enabled);
    return GET();
  } catch {
    return new Response(null, { status: 500 });
  }
}
