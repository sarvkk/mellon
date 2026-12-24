import { isLoopbackHostname } from "@/lib/auth";

interface AcpHttpMcpServer {
  type: "http";
  name: string;
  url: string;
  headers: { name: string; value: string }[];
}

export function configuredMcpServers(
  initialization: unknown,
  env: Record<string, string | undefined> = process.env,
): AcpHttpMcpServer[] {
  const result = initialization as {
    agentCapabilities?: { mcpCapabilities?: { http?: boolean } };
  } | null;
  if (result?.agentCapabilities?.mcpCapabilities?.http !== true || !env.MELLON_ACP_MCP_URL) {
    return [];
  }

  const url = new URL(env.MELLON_ACP_MCP_URL);
  if (
    url.username || url.password || url.hash ||
    (url.protocol !== "https:" && !(url.protocol === "http:" && isLoopbackHostname(url.hostname)))
  ) {
    throw new Error("ACP MCP URL must use HTTPS or loopback HTTP, without embedded credentials.");
  }
  const token = env.MELLON_ACP_MCP_BEARER_TOKEN?.trim();
  return [{
    type: "http",
    name: "mellon-mcp",
    url: url.toString(),
    headers: token ? [{ name: "Authorization", value: `Bearer ${token}` }] : [],
  }];
}
