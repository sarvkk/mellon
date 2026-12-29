import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { z } from "zod";
import { MELLON_STUDY_BASE_INSTRUCTIONS } from "./tutor-context";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { getMellonHome } from "../backup";
import { writeFileAtomicSync } from "../fs-atomic";

export type AcpRuntimeLane = "study" | "code";

export function studyCwd() {
  return path.join(getMellonHome(), "study-cwd");
}

export function ensureStudyCwd() {
  const cwd = studyCwd();
  fs.mkdirSync(cwd, { recursive: true, mode: 0o700 });
  return cwd;
}

export function runtimeLane(options: {
  learningMode?: string;
  sessionMode?: string;
  cwd?: string;
  projectId?: string;
  tutorContext?: { notes?: string };
}): AcpRuntimeLane {
  if (
    process.env.MELLON_ACP_DISABLE_STUDY_LANE === "1" ||
    options.learningMode === "code" ||
    options.sessionMode === "accept-edits" ||
    options.projectId ||
    options.tutorContext?.notes
  )
    return "code";
  const cwd = options.cwd;
  return !cwd ||
    [process.cwd(), process.env.ACP_DEFAULT_CWD, studyCwd()].some(
      (root) => root && path.resolve(root) === path.resolve(cwd),
    )
    ? "study"
    : "code";
}

export const studyConfig = {
  project_doc_max_bytes: 0,
  web_search: "disabled",
  sandbox_mode: "read-only",
  approval_policy: "never",
  allow_login_shell: false,
  features: {
    code_mode: false,
    code_mode_only: false,
    goals: false,
    image_generation: false,
    view_image: false,
    plugins: false,
    apps: false,
    shell_tool: false,
    sleep_tool: false,
    browser_use: false,
    computer_use: false,
    in_app_browser: false,
    multi_agent: false,
    multi_agent_v2: false,
    tool_suggest: false,
    memories: false,
    skip_host_skill_discovery: true,
    shell_snapshot: false,
    child_agents_md: false,
    unified_exec: false,
    js_repl: false,
    remote_plugin: false,
    skill_mcp_dependency_install: false,
  },
};

function codexStudyHome() {
  return path.join(getMellonHome(), "agent-homes", "codex-study");
}

const codexModelCatalogSchema = z.object({
  models: z.array(z.object({ slug: z.string() }).passthrough()).min(1),
});

function parseCodexModelCatalog(raw: string) {
  return codexModelCatalogSchema.parse(JSON.parse(raw)).models;
}

async function loadCodexModels(
  sourceCodexHome: string,
  env: NodeJS.ProcessEnv,
  bin: string,
  cwd: string,
) {
  const cacheFile = path.join(sourceCodexHome, "models_cache.json");
  try {
    return parseCodexModelCatalog(fs.readFileSync(cacheFile, "utf8"));
  } catch {
    // Missing, unreadable, invalid JSON, or failed schema validation: fall back to bundled export.
  }
  const { stdout } = await promisify(execFile)(bin, ["debug", "models", "--bundled"], {
    env,
    cwd,
    timeout: 1500,
    maxBuffer: 8 * 1024 * 1024,
    windowsHide: true,
  });
  return parseCodexModelCatalog(stdout);
}

// Current Codex catalogs force the exec namespace even with shell_tool off.
// Prefer Codex's live cached server catalog, falling back to the bundled binary export.
export async function configureStudyCodex(env: NodeJS.ProcessEnv, bin: string, cwd: string) {
  const sourceCodexHome = process.env.CODEX_HOME || path.join(os.homedir(), ".codex");
  const home = codexStudyHome();
  fs.mkdirSync(home, { recursive: true, mode: 0o700 });
  env.CODEX_HOME = env.HOME = home;
  let catalog: string | undefined;
  try {
    const models = await loadCodexModels(sourceCodexHome, env, bin, cwd);
    if (
      models.some(
        (model) => model.tool_mode === "code_mode_only" || model.apply_patch_tool_type != null,
      )
    ) {
      const data = JSON.stringify({
        models: models.map((model) => ({
          ...model,
          tool_mode: null,
          apply_patch_tool_type: null,
        })),
      });
      const file = path.join(home, "study-models.json");
      if (!fs.existsSync(file) || fs.readFileSync(file, "utf8") !== data)
        writeFileAtomicSync(file, data, { backup: false });
      catalog = file;
    }
  } catch {
    // Older CLIs and standalone ACP adapters may have no catalog export.
  }
  ensureCodexStudyHome(MELLON_STUDY_BASE_INSTRUCTIONS, catalog);
}

export function ensureCodexStudyHome(baseInstructions: string, catalog?: string) {
  const home = codexStudyHome();
  fs.mkdirSync(home, { recursive: true, mode: 0o700 });
  const auth = path.resolve(process.env.CODEX_HOME || path.join(os.homedir(), ".codex"), "auth.json");
  const link = path.join(home, "auth.json");
  if (auth === link) throw new Error("Study home must be separate from CODEX_HOME");
  const existing = fs.lstatSync(link, { throwIfNoEntry: false });
  const present = fs.existsSync(auth);
  if (existing?.isSymbolicLink() && (!present || fs.readlinkSync(link) !== auth)) fs.unlinkSync(link);
  if (present && !fs.existsSync(link)) {
    try {
      fs.symlinkSync(auth, link, "file");
    } catch (error) {
      if (
        !fs.lstatSync(link, { throwIfNoEntry: false })?.isSymbolicLink() ||
        fs.readlinkSync(link) !== auth
      )
        throw error;
    }
  }
  const { features, ...settings } = studyConfig;
  const lines = (values: Record<string, unknown>) =>
    Object.entries(values).map(([key, value]) => key + " = " + JSON.stringify(value));
  const skills = ["imagegen", "openai-docs", "skill-creator", "skill-installer"];
  const config = [
    ...lines({
      ...settings,
      instructions: baseInstructions,
      ...(catalog ? { model_catalog_json: catalog } : {}),
    }),
    "[features]",
    ...lines(features),
    "[agents]",
    "enabled = false",
    ...skills.flatMap((name) => ["[[skills.config]]", ...lines({ name, enabled: false })]),
    "",
  ].join("\n");
  const file = path.join(home, "config.toml");
  if (!fs.existsSync(file) || fs.readFileSync(file, "utf8") !== config)
    writeFileAtomicSync(file, config);
  return home;
}
