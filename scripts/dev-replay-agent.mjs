#!/usr/bin/env node

import fs from "node:fs";
import readline from "node:readline";

if (process.argv.includes("--version")) {
  console.log("0.1.0-replay");
  process.exit(0);
}

const delayArg = process.argv.find((a) => a.startsWith("--delay-ms="));
const fixturePath = process.argv.find((arg) => arg.startsWith("--fixture="))?.slice("--fixture=".length);
const fixture = fixturePath ? fs.readFileSync(fixturePath, "utf8").split(/\r?\n/)
  .filter((line) => line.trim())
  .map((line, index) => {
    const update = JSON.parse(line);
    if (!update || typeof update.sessionUpdate !== "string") {
      throw new Error(`Fixture line ${index + 1} must be an ACP session update.`);
    }
    return update;
  }) : null;
const CHUNK_DELAY_MS = delayArg ? Math.max(0, Number(delayArg.split("=")[1]) || 0) : 15;

let sessionCounter = 0;
let clientRequestCounter = 0;
const cancelledSessions = new Set();
const pendingClientRequests = new Map();

function send(obj) {
  process.stdout.write(`${JSON.stringify(obj)}\n`);
}

function sendNotification(method, params) {
  send({ jsonrpc: "2.0", method, params });
}

function requestClient(method, params) {
  const id = `replay-req-${++clientRequestCounter}`;
  return new Promise((resolve) => {
    pendingClientRequests.set(id, resolve);
    send({ jsonrpc: "2.0", id, method, params });
  });
}

function sleep(ms) {
  return ms > 0 ? new Promise((resolve) => setTimeout(resolve, ms)) : Promise.resolve();
}

function buildReplayChunks(promptText) {
  const lower = promptText.toLowerCase();
  if (lower.includes("numbered-choice-fixture")) return ["Pick one.\n\nChoices:\n1. Left\n2. Right"];
  if (
    lower.includes("/quiz") ||
    lower.includes("active-recall & transfer drill") ||
    lower.includes("active-recall")
  ) {
    return [
      "### Quick Active-Recall Check\n\n",
      "Before checking the hint, explain in your own words why **atomic rename** (`write temp` -> `rename`) prevents half-written JSON files on POSIX filesystems.\n\n",
      "$$P(\\text{torn write}) \\approx 0 \\quad \\text{when } \\texttt{rename()} \\text{ is same-filesystem}$$\n\n",
      "```concepts\n{\"concepts\":[{\"name\":\"Atomic File Writes\",\"mastery\":\"practiced\"}]}\n```",
    ];
  }
  return [
    "### Replay Agent Response\n\n",
    `Received prompt: \`${promptText.slice(0, 80)}\`\n\n`,
    "Here is an inline equation \\(E = mc^2\\) and a display equation:\n\n",
    "\\[\\nabla \\cdot \\mathbf{E} = \\frac{\\rho}{\\varepsilon_0}\\]\n\n",
    "```ts\nexport function replayCheck(): string {\n  return \"ok\";\n}\n```\n\n",
    "```concepts\n{\"concepts\":[{\"name\":\"ACP Replay Testing\",\"mastery\":\"introduced\"}]}\n```",
  ];
}

async function handlePrompt(id, params) {
  const sessionId = params?.sessionId || "replay-session-1";
  cancelledSessions.delete(sessionId);
  const blocks = Array.isArray(params?.prompt) ? params.prompt : [];
  const promptText = blocks
    .map((block) => (typeof block?.text === "string" ? block.text : ""))
    .filter(Boolean)
    .join("\n")
    .trim();

  let permissionNote = "";
  if (/\[permission\]/i.test(promptText) || promptText.toLowerCase().includes("request permission")) {
    const result = await requestClient("session/request_permission", {
      sessionId,
      toolCall: {
        toolCallId: "replay-perm-1",
        title: "Replay tool permission",
        kind: "execute",
        rawInput: { command: "echo replay" },
      },
      options: [
        { optionId: "allow_once", name: "Allow once", kind: "allow_once" },
        { optionId: "reject_once", name: "Deny", kind: "reject_once" },
      ],
    });
    const outcome = result?.outcome;
    const decision =
      outcome?.outcome === "selected" && outcome.optionId ? outcome.optionId : "cancelled";
    permissionNote = `Permission decision: \`${decision}\`\n\n`;
  }

  if (fixture) {
    for (const update of fixture) {
      if (cancelledSessions.has(sessionId)) break;
      sendNotification("session/update", { sessionId, update });
      await sleep(CHUNK_DELAY_MS);
    }
    send({
      jsonrpc: "2.0",
      id,
      result: { stopReason: cancelledSessions.has(sessionId) ? "cancelled" : "end_turn" },
    });
    return;
  }

  sendNotification("session/update", {
    sessionId,
    update: {
      sessionUpdate: "agent_thought_chunk",
      content: { type: "text", text: "Loading deterministic replay fixture..." },
    },
  });

  await sleep(CHUNK_DELAY_MS);
  if (cancelledSessions.has(sessionId)) {
    send({ jsonrpc: "2.0", id, result: { stopReason: "cancelled" } });
    return;
  }

  sendNotification("session/update", {
    sessionId,
    update: {
      sessionUpdate: "tool_call",
      toolCallId: "replay-tool-1",
      title: "Read replay fixture",
      kind: "read",
      status: "in_progress",
    },
  });

  await sleep(CHUNK_DELAY_MS);
  sendNotification("session/update", {
    sessionId,
    update: {
      sessionUpdate: "tool_call_update",
      toolCallId: "replay-tool-1",
      title: "Read replay fixture",
      kind: "read",
      status: "completed",
    },
  });

  const chunks = buildReplayChunks(promptText);
  if (permissionNote) chunks.splice(1, 0, permissionNote);
  for (const text of chunks) {
    if (cancelledSessions.has(sessionId)) {
      send({ jsonrpc: "2.0", id, result: { stopReason: "cancelled" } });
      return;
    }
    sendNotification("session/update", {
      sessionId,
      update: {
        sessionUpdate: "agent_message_chunk",
        content: { type: "text", text },
      },
    });
    await sleep(CHUNK_DELAY_MS);
  }

  send({
    jsonrpc: "2.0",
    id,
    result: {
      stopReason: "end_turn",
      usage: { inputTokens: 120, outputTokens: 85, totalTokens: 205 },
    },
  });
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });

rl.on("line", (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;

  let msg;
  try {
    msg = JSON.parse(trimmed);
  } catch {
    return;
  }

  const { id, method, params } = msg;

  if (!method && id !== undefined && pendingClientRequests.has(id)) {
    const resolve = pendingClientRequests.get(id);
    pendingClientRequests.delete(id);
    resolve(msg.result ?? msg.error ?? {});
    return;
  }

  if (method === "initialize") {
    send({
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: 1,
        agentInfo: { name: "mellon-replay-agent", version: "0.1.0" },
        agentCapabilities: { loadSession: false },
      },
    });
  } else if (method === "session/new") {
    sessionCounter += 1;
    send({
      jsonrpc: "2.0",
      id,
      result: {
        sessionId: `replay-session-${sessionCounter}`,
        modes: {
          currentModeId: "plan",
          availableModes: [
            { id: "default", name: "Default" },
            { id: "plan", name: "Plan" },
            { id: "accept-edits", name: "Accept Edits" },
          ],
        },
        configOptions: [
          {
            id: "model",
            name: "Model",
            category: "model",
            currentValue: "replay-deterministic-v1",
            options: [{ value: "replay-deterministic-v1", name: "Replay Deterministic v1" }],
          },
        ],
      },
    });
  } else if (method === "session/set_mode" || method === "session/set_config_option") {
    send({ jsonrpc: "2.0", id, result: {} });
  } else if (method === "session/cancel") {
    if (params?.sessionId) cancelledSessions.add(params.sessionId);
    if (id !== undefined) send({ jsonrpc: "2.0", id, result: {} });
  } else if (method === "session/prompt") {
    void handlePrompt(id, params);
  } else if (id !== undefined) {
    send({
      jsonrpc: "2.0",
      id,
      error: { code: -32601, message: `Method not found: ${method}` },
    });
  }
});
