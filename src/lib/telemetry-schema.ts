export const agents = [
  "agy",
  "claude",
  "codex",
  "opencode",
  "copilot",
  "grok",
  "local",
  "api",
  "other",
];
export const modes = [
  "explain",
  "plan",
  "feynman",
  "quiz",
  "code",
  "crucible",
  "other",
];
export const uuid =
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;

export function sanitize(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const { event, id, agent, mode, status, duration } = value as Record<
    string,
    unknown
  >;
  if (typeof id !== "string" || !uuid.test(id)) return null;
  const count = Object.keys(value).length;
  if (event === "app_started" && count === 2) return { event, id };
  if (
    event !== "turn_completed" ||
    count !== 6 ||
    typeof agent !== "string" ||
    !agents.includes(agent) ||
    typeof mode !== "string" ||
    !modes.includes(mode) ||
    typeof status !== "string" ||
    !["done", "error", "cancelled"].includes(status) ||
    typeof duration !== "string" ||
    !["under10s", "10to59s", "minutePlus"].includes(duration)
  )
    return null;
  return { event, id, agent, mode, status, duration };
}
