import { NextRequest, NextResponse } from "next/server";
import { Cursor } from "@cursor/sdk";
import { clearAcpBinaryCache } from "@/lib/acp/binaries";
import { hasGrokSdkEnvKey } from "@/lib/acp/grok-sdk-runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const envKey = hasGrokSdkEnvKey();
  try {
    const auth = await Cursor.auth.status();
    return NextResponse.json({
      envKey,
      ...auth,
    });
  } catch (err) {
    return NextResponse.json(
      {
        envKey,
        status: "logged-out",
        error: err instanceof Error ? err.message : "Failed to read Grok Build auth status",
      },
      { status: 500 },
    );
  }
}

export async function POST(req: NextRequest) {
  let action: "login" | "logout" = "login";
  try {
    const body = (await req.json()) as { action?: string };
    if (body?.action === "logout") action = "logout";
  } catch {
    // empty body defaults to login
  }

  try {
    if (action === "logout") {
      await Cursor.auth.logout();
      clearAcpBinaryCache("grok");
      return NextResponse.json({ ok: true, status: "logged-out" });
    }

    let loginUrl: string | undefined;
    const result = await Cursor.auth.login({
      openBrowser: true,
      onLoginUrl: (url) => {
        loginUrl = url;
      },
    });
    clearAcpBinaryCache("grok");
    return NextResponse.json({
      ok: true,
      status: "logged-in",
      email: result.email,
      apiKeyExpiresAtMs: result.apiKeyExpiresAtMs,
      loginUrl,
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Grok Build authentication failed",
      },
      { status: 500 },
    );
  }
}
