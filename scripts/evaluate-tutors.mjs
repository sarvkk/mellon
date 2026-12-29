import { register } from "node:module";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
register("./ts-test-loader.mjs", import.meta.url);
const { compareRuns, scenarios } = await import("./tutor-scenarios.ts");

async function sample(agentId, prompt) {
  const response = await fetch("http://127.0.0.1:3000/api/acp/stream", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      agentId,
      trackId: randomUUID(),
      turnId: randomUUID(),
      learningMode: "explain",
      sessionMode: "plan",
      learnerPrompt:
        "Beginner. Use concrete examples and keep replies concise.",
      prompt,
    }),
  });
  if (!response.ok) throw new Error(`${agentId}: HTTP ${response.status}`);
  let answer = "";
  for (const frame of (await response.text()).split("\n\n")) {
    const event = frame.match(/^event: (.+)$/m)?.[1];
    if (!event || !["delta", "error", "done"].includes(event)) continue;
    const data = JSON.parse(frame.match(/^data: (.+)$/m)[1]);
    if (event === "error") throw new Error(`${agentId}: ${data.message}`);
    if (event === "delta") answer += data.text;
    if (event === "done" && !data.cancelled) return answer;
  }
  throw new Error(`${agentId}: incomplete response`);
}

const [mode, ...agents] = process.argv.slice(2);
if (!mode) {
  console.log(JSON.stringify(scenarios, null, 2));
} else {
  const input = mode === "--live" ? {} : JSON.parse(readFileSync(mode, "utf8"));
  const runs = input.runs ?? input;
  if (mode === "--live") {
    if (new Set(agents).size < 2)
      throw new Error("Pass two different provider IDs.");
    for (const agent of new Set(agents)) {
      runs[agent] = {};
      for (const { id, prompt } of scenarios)
        runs[agent][id] = await sample(agent, prompt);
    }
  }
  console.log(JSON.stringify({ runs, comparison: compareRuns(runs) }, null, 2));
}
