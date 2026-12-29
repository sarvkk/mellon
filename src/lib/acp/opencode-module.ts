import { MELLON_STUDY_BASE_INSTRUCTIONS } from "./tutor-context";
import type { AcpRuntimeLane } from "./study-lane";
import {
  getPersistentAcpRuntime,
  type AcpProviderHooks,
  type LiveToolEvent,
  type PersistentAcpRuntime,
} from "./acp-runtime";
import type { AcpConfigOptionValue, AcpSessionInfo } from "./protocol";

const OPENCODE_PREFERRED_PREFIXES = ["opencode/", "anthropic/", "openai/", "google/", "github-copilot/"];

function scoreModel(opt: AcpConfigOptionValue, currentValue?: string): number {
  if (opt.value === currentValue) return -1000;
  const idx = OPENCODE_PREFERRED_PREFIXES.findIndex((p) => opt.value.startsWith(p));
  if (idx >= 0) return idx;
  return 100;
}

/**
 * Curate OpenCode's large model catalog so the active model and primary providers
 * appear first in the PromptBar picker. The picker list is truncated to 80 models.
 */
export function normalizeOpenCodeSessionInfo(info: AcpSessionInfo): AcpSessionInfo {
  const configOptions = info.configOptions.map((opt) => {
    if ((opt.id !== "model" && opt.category !== "model") || !Array.isArray(opt.options)) {
      return opt;
    }
    const sorted = [...opt.options].sort((a, b) => {
      const diff = scoreModel(a, opt.currentValue) - scoreModel(b, opt.currentValue);
      if (diff !== 0) return diff;
      return a.name.localeCompare(b.name);
    });
    return {
      ...opt,
      options: sorted.slice(0, 80),
    };
  });
  return { ...info, configOptions };
}

function normalizeOpenCodeToolEvent(
  update: Record<string, unknown>,
  base: LiveToolEvent,
): LiveToolEvent {
  const toolKind = String(update.kind || base.kind || "").toLowerCase();
  if (toolKind === "bash" || toolKind === "shell") {
    return { ...base, kind: "terminal" };
  }
  if (toolKind === "read" || toolKind === "grep" || toolKind === "glob") {
    return { ...base, kind: "search" };
  }
  return base;
}

export const OPENCODE_HOOKS: AcpProviderHooks = {
  alwaysSetModel: false,
  normalizeToolEvent: normalizeOpenCodeToolEvent,
  normalizeSessionInfo: normalizeOpenCodeSessionInfo,
};

export function getOpenCodeRuntime(cwd: string, lane: AcpRuntimeLane = "code"): PersistentAcpRuntime {
  const hooks =
    lane === "study"
      ? {
          ...OPENCODE_HOOKS,
          env: {
            OPENCODE_CONFIG_CONTENT: JSON.stringify({
              default_agent: "tutor",
              instructions: [],
              plugin: [],
              agent: {
                tutor: {
                  mode: "primary",
                  description: "Zero-tool study tutor",
                  prompt: MELLON_STUDY_BASE_INSTRUCTIONS,
                  tools: { "*": false },
                  permission: { "*": "deny" },
                },
              },
            }),
          },
        }
      : OPENCODE_HOOKS;
  return getPersistentAcpRuntime("opencode", cwd, hooks, undefined, lane);
}
