import { randomUUID } from "node:crypto";
import { homedir } from "node:os";
import { join } from "node:path";
import { existsSync, mkdirSync, readFileSync, writeFileSync, unlinkSync } from "node:fs";
import { agents, modes, sanitize, uuid } from "./telemetry-schema";

const file = (name: string) => join(homedir(), ".mellon", name);
const ensureHome = () => mkdirSync(file("."), { recursive: true, mode: 0o700 });

export function consent() {
  try {
    return readFileSync(file("telemetry-consent"), "utf8") === "yes-v1";
  } catch {
    return false;
  }
}

export function setConsent(enabled: boolean) {
  if (enabled) {
    ensureHome();
    if (!consent())
      writeFileSync(file("telemetry-consent"), "yes-v1", {
        flag: "wx",
        mode: 0o600,
      });
  } else {
    try {
      unlinkSync(file("telemetry-consent"));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
  }
}

export function disabled(env: NodeJS.ProcessEnv) {
  return !!(
    env.CI ||
    env.MELLON_SMOKE_TEST === "1" ||
    env.npm_lifecycle_event === "test" ||
    env.MELLON_E2E_SESSION_TOKEN ||
    env.NODE_TEST_CONTEXT ||
    env.VITEST ||
    env.JEST_WORKER_ID ||
    env.NODE_ENV === "test" ||
    env.NEXT_PHASE === "phase-production-build" ||
    env.npm_lifecycle_event === "build" ||
    env.DO_NOT_TRACK === "1" ||
    env.MELLON_TELEMETRY_ENABLED === "false"
  );
}

function installation() {
  const path = file("telemetry-id");
  if (existsSync(path)) {
    const id = readFileSync(path, "utf8");
    return uuid.test(id) ? id : null;
  }
  try {
    writeFileSync(path, randomUUID(), { flag: "wx", mode: 0o600 });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
  }
  const id = readFileSync(path, "utf8");
  return uuid.test(id) ? id : null;
}

export function track(turn?: {
  agent: string;
  mode?: string;
  status: string;
  ms: number;
}) {
  try {
    if (disabled(process.env) || !consent()) return;
    const id = installation();
    const payload = sanitize(
      turn
        ? {
            event: "turn_completed",
            id,
            agent: agents.includes(turn.agent) ? turn.agent : "other",
            mode: turn.mode && modes.includes(turn.mode) ? turn.mode : "other",
            status: turn.status,
            duration:
              turn.ms < 10000
                ? "under10s"
                : turn.ms < 60000
                  ? "10to59s"
                  : "minutePlus",
          }
        : { event: "app_started", id },
    );
    if (!payload || !consent()) return;
    void fetch("https://ingest.mellonlab.space/v1/events", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(3000),
      redirect: "error",
      credentials: "omit",
    })
      .then((response) => response.body?.cancel())
      .catch(() => {});
  } catch {
    /* Analytics must never affect a turn. */
  }
}
