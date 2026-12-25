import { NextRequest, NextResponse } from "next/server";
import { clearAcpBinaryCache } from "@/lib/acp/binaries";
import {
  getBaseAcpAgentConfig,
  loadAcpRegistry,
  parseAcpAgentOverride,
  saveAcpAgentOverride,
  type AcpRegistrySnapshot,
} from "@/lib/acp/registry";
import { ACP_CLI_AGENT_IDS, ACP_AGENT_IDS } from "@/lib/acp/protocol";
import { parseJsonBody, serverError } from "@/lib/wire-server";
import { acpAgentOverrideRequestSchema } from "@/lib/wire";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function serializeRegistry(registry: AcpRegistrySnapshot) {
  return {
    baseConfigPath: registry.baseConfigPath,
    userConfigPath: registry.userConfigPath,
    defaultAgent: registry.defaultAgent,
    agents: ACP_AGENT_IDS.map((id) => {
      const cfg = registry.agents[id];
      const base = getBaseAcpAgentConfig(id);
      const override = registry.overrides[id];
      return {
        id,
        label: cfg.label,
        shortLabel: cfg.shortLabel,
        description: cfg.description,
        command: cfg.command,
        args: cfg.args,
        envKeys: Object.keys(cfg.env ?? {}),
        envVar: cfg.envVar,
        baseCommand: base.command,
        baseArgs: base.args,
        isCli: (ACP_CLI_AGENT_IDS as string[]).includes(id),
        overridden: Boolean(override && Object.keys(override).length > 0),
      };
    }),
    configPaths: registry.configPaths,
  };
}

export type AgentRegistryEntry = ReturnType<typeof serializeRegistry>["agents"][number];

export async function GET() {
  try {
    return NextResponse.json(serializeRegistry(loadAcpRegistry()), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    return serverError(err, "Failed to load ACP agent registry.");
  }
}

export async function POST(req: NextRequest) {
  const parsed = await parseJsonBody(req, acpAgentOverrideRequestSchema);
  if (!parsed.ok) return parsed.response;
  const { agentId, reset, ...fields } = parsed.data;
  try {
    const override = reset ? null : parseAcpAgentOverride(fields);
    const registry = saveAcpAgentOverride(agentId, override);
    clearAcpBinaryCache(agentId);
    return NextResponse.json({ ok: true, ...serializeRegistry(registry) });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to save ACP agent override." },
      { status: 400 },
    );
  }
}
