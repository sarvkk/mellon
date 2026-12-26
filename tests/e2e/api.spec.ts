import { test, expect } from "@playwright/test";

test.beforeEach(async ({ request }) => {
  const res = await request.post("/api/workspace", { data: { sessions: [] } });
  expect(res.ok()).toBeTruthy();
});

test("search API indexes workspace tracks/turns and validates query", async ({ request }) => {
  const token = "zqxjv-search-probe";
  const save = await request.post("/api/workspace", {
    data: {
      sessions: [
        {
          id: "search-track",
          title: `Study ${token}`,
          updatedAt: new Date().toISOString(),
        },
      ],
      turnsByTrack: {
        "search-track": [
          {
            id: "search-turn",
            prompt: `Explain ${token}`,
            answerMarkdown: `Deep dive on ${token}.`,
          },
        ],
      },
    },
  });
  expect(save.ok()).toBeTruthy();

  const found = await request.get(`/api/search?q=${encodeURIComponent(token)}`);
  expect(found.ok()).toBeTruthy();
  const body = (await found.json()) as {
    query: string;
    results: Array<{ kind: string; title: string; snippet: string }>;
  };
  expect(body.query).toBe(token);
  expect(body.results.length).toBeGreaterThan(0);
  expect(body.results.some((hit) => hit.kind === "turn" || hit.kind === "track")).toBe(true);

  const search = await request.post("/api/search", { data: { q: token, limit: 12 } });
  expect(search.ok()).toBeTruthy();
  expect((await search.json()).results).toContainEqual(expect.objectContaining({ kind: body.results[0].kind }));
  expect((await request.post("/api/search", { data: {} })).status()).toBe(400);

  const missing = await request.get("/api/search");
  expect(missing.status()).toBe(400);
});

test("mcp gateway responds to HTTP JSON-RPC lifecycle and guards project cwd", async ({
  request,
}) => {
  const meta = await request.get("/api/mcp");
  expect(meta.ok()).toBeTruthy();
  expect(await meta.json()).toMatchObject({ name: "mellon", transport: "http-jsonrpc" });

  const init = await request.post("/api/mcp", {
    data: {
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2025-03-26" },
    },
  });
  expect(init.ok()).toBeTruthy();
  const initBody = (await init.json()) as {
    result: {
      protocolVersion: string;
      capabilities: { tools: { listChanged: boolean } };
      serverInfo: { name: string };
    };
  };
  expect(initBody.result.protocolVersion).toBe("2025-03-26");
  expect(initBody.result.capabilities.tools.listChanged).toBe(false);
  expect(initBody.result.serverInfo.name).toBe("mellon");

  const notify = await request.post("/api/mcp", {
    data: { jsonrpc: "2.0", method: "notifications/initialized" },
  });
  expect(notify.status()).toBe(202);
  expect(await notify.text()).toBe("");

  // Default session mode is plan: read-only tools only.
  const list = await request.post("/api/mcp", {
    data: { jsonrpc: "2.0", id: 2, method: "tools/list" },
  });
  expect(list.ok()).toBeTruthy();
  const listBody = (await list.json()) as { result: { tools: Array<{ name: string }> } };
  const names = listBody.result.tools.map((tool) => tool.name);
  expect(names).toContain("read");
  expect(names).not.toContain("write");

  const call = await request.post("/api/mcp", {
    data: {
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: { name: "read", arguments: { path: "CHANGELOG.md", limit: "3" } },
    },
  });
  expect(call.ok()).toBeTruthy();
  const callBody = (await call.json()) as {
    result: { content: Array<{ type: string; text: string }>; isError: boolean };
  };
  expect(callBody.result.isError).toBe(false);
  expect(callBody.result.content[0]?.text.length).toBeGreaterThan(0);

  const forbiddenCwd = await request.post(`/api/mcp?cwd=${encodeURIComponent("/etc")}`, {
    data: { jsonrpc: "2.0", id: 4, method: "ping" },
  });
  expect(forbiddenCwd.status()).toBe(403);
});

test("acp agent registry persists overrides and resets to base config", async ({ request }) => {
  const initial = await request.get("/api/acp/agents");
  expect(initial.ok()).toBeTruthy();
  const initialBody = (await initial.json()) as {
    agents: Array<{ id: string; command: string; overridden: boolean; baseCommand: string }>;
  };
  const opencode = initialBody.agents.find((agent) => agent.id === "opencode");
  expect(opencode).toBeTruthy();
  if (!opencode) return;
  expect(opencode.overridden).toBe(false);

  const saved = await request.post("/api/acp/agents", {
    data: { agentId: "opencode", command: "/opt/custom/opencode", args: ["acp", "--custom"] },
  });
  expect(saved.ok()).toBeTruthy();
  const savedBody = (await saved.json()) as {
    agents: Array<{ id: string; command: string; args: string[]; overridden: boolean }>;
  };
  const savedOpencode = savedBody.agents.find((agent) => agent.id === "opencode");
  expect(savedOpencode?.overridden).toBe(true);
  expect(savedOpencode?.command).toBe("/opt/custom/opencode");
  expect(savedOpencode?.args).toEqual(["acp", "--custom"]);

  const reset = await request.post("/api/acp/agents", {
    data: { agentId: "opencode", reset: true },
  });
  expect(reset.ok()).toBeTruthy();
  const resetBody = (await reset.json()) as {
    agents: Array<{ id: string; command: string; overridden: boolean }>;
  };
  const resetOpencode = resetBody.agents.find((agent) => agent.id === "opencode");
  expect(resetOpencode?.overridden).toBe(false);
  expect(resetOpencode?.command).toBe(opencode.baseCommand);

  const invalid = await request.post("/api/acp/agents", {
    data: { agentId: "not-an-agent" },
  });
  expect(invalid.status()).toBe(400);
});

test("production API rejects requests without a session token", async ({ baseURL }) => {
  const response = await fetch(new URL("/api/workspace", baseURL));
  expect(response.status).toBe(401);
});
