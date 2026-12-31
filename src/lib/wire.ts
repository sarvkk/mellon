import { parseRoadmap, type Roadmap } from "./roadmap";
import { z } from "zod";

const roadmapFieldSchema = z.unknown().transform((value, ctx): Roadmap => {
  const parsed = parseRoadmap(value);
  if (!parsed) {
    ctx.addIssue({ code: "custom", message: "Invalid roadmap" });
    return z.NEVER;
  }
  return parsed;
});

export const acpAgentIdSchema = z.enum([
  "agy",
  "claude",
  "codex",
  "opencode",
  "copilot",
  "grok",
  "local",
  "api",
]);

export const acpSessionModeSchema = z.enum(["default", "plan", "accept-edits"]);
export const learningModeSchema = z.enum(["explain", "plan", "feynman", "quiz", "code", "crucible"]);
export const apiStandardSchema = z.enum(["openai-compatible", "ollama", "anthropic"]);

export const httpProviderConfigSchema = z.object({
  preset: z.string(),
  label: z.string(),
  standard: apiStandardSchema,
  baseUrl: z.string(),
  apiKey: z.string().optional(),
  customModel: z.string().optional(),
});

export const acpAttachmentSchema = z
  .object({
    name: z.string().min(1),
    mimeType: z.string().min(1),
    data: z.string(),
    size: z.number().optional(),
  })
  .transform((value) => ({
    name: value.name,
    mimeType: value.mimeType,
    data: value.data,
    size: value.size ?? 0,
  }));

export const httpTurnHistoryItemSchema = z.object({
  prompt: z.string(),
  answer: z.string().optional().default(""),
});


export const streamRequestSchema = z.object({
  prompt: z.string().optional(),
  agentId: acpAgentIdSchema.optional(),
  trackId: z.string().optional(),
  sessionMode: acpSessionModeSchema.optional(),
  learningMode: learningModeSchema.optional(),
  model: z.string().optional(),
  effort: z.string().optional(),
  speed: z.string().optional(),
  serviceTier: z.string().optional(),
  cwd: z.string().optional(),
  projectId: z.string().max(128).optional(),
  learnerPrompt: z.string().optional(),
  roadmap: roadmapFieldSchema.optional(),
  objective: z.string().max(320).optional(),
  resume: z.string().max(1400).optional(),
  switched: z.boolean().optional(),
  attachments: z.array(acpAttachmentSchema).optional(),
  providerConfig: httpProviderConfigSchema.optional(),
  history: z.array(httpTurnHistoryItemSchema).optional(),
  abortOnDisconnect: z.boolean().optional(),
  turnId: z.string().optional(),
  resumeTurnId: z.string().optional(),
  cursor: z.number().optional(),
});
export type StreamRequest = z.infer<typeof streamRequestSchema>;

export const abortRequestSchema = z.object({
  agentId: acpAgentIdSchema.optional(),
  trackId: z.string().optional(),
  cwd: z.string().optional(),
});
export type AbortRequest = z.infer<typeof abortRequestSchema>;

export const permissionResolveRequestSchema = z.object({
  requestId: z.string().trim().min(1),
  optionId: z.string().nullable().optional(),
});

export const acpModelsQuerySchema = z.object({
  // Unknown agent IDs fall back to "agy" in the route, so keep this permissive.
  agentId: z.string().optional(),
  cwd: z.string().optional(),
  refresh: z.string().optional(),
});

export const acpAgentOverrideRequestSchema = z.object({
  agentId: z.enum(["agy", "claude", "codex", "opencode", "copilot", "grok"]),
  reset: z.boolean().optional(),
  command: z.string().max(500).optional(),
  args: z.array(z.string().max(300)).max(32).optional(),
  env: z.record(z.string().max(100), z.string().max(1000)).optional(),
  label: z.string().max(120).optional(),
  shortLabel: z.string().max(60).optional(),
  description: z.string().max(400).optional(),
});

export const acpModelsPostSchema = z.object({
  agentId: acpAgentIdSchema,
  providerConfig: httpProviderConfigSchema.optional(),
});

export const turnsQuerySchema = z.object({
  trackId: z.string().optional(),
  active: z.enum(["0", "1"]).optional(),
});

export const usageQuerySchema = z.object({
  range: z.enum(["24h", "7d", "30d", "90d"]).optional().default("24h"),
});

export const acpTurnsResponseSchema = z.object({
  turns: z.array(
    z.object({
      turnId: z.string(),
      trackId: z.string(),
      agentId: acpAgentIdSchema,
      prompt: z.string(),
      model: z.string().optional(),
      sessionMode: acpSessionModeSchema.optional(),
      learningMode: learningModeSchema.optional(),
      status: z.enum(["running", "done", "error"]),
      lastSeq: z.number(),
      projectId: z.string().optional(),
      createdAt: z.string(),
      finishedAtMs: z.number().optional(),
    }),
  ),
});
export type AcpTurnsResponse = z.infer<typeof acpTurnsResponseSchema>;

export const workspaceTurnSchema = z
  .object({ id: z.string().min(1) })
  .catchall(z.unknown());
export const workspaceSessionSchema = z
  .object({ id: z.string().min(1) })
  .catchall(z.unknown());

export const workspaceSnapshotPayloadSchema = z.object({
  sessions: z.array(workspaceSessionSchema).optional(),
  turnsByTrack: z.record(z.string(), z.array(workspaceTurnSchema)).optional(),
  turnCountsByTrack: z.record(z.string(), z.number().int().min(0)).optional(),
  loadedTrackIds: z.array(z.string()).optional(),
  drafts: z.array(z.unknown()).optional(),
  draftsByTrack: z.record(z.string(), z.string()).optional(),
  composerDraft: z.string().optional(),
  activeSessionId: z.string().optional(),
  selectedModels: z.record(z.string(), z.string()).optional(),
  selectedEfforts: z.record(z.string(), z.string()).optional(),
  showCalibration: z.boolean().optional(),
  preferences: z.record(z.string(), z.unknown()).optional(),
  updatedAt: z.string().optional(),
  revision: z.string().optional(),
  draftRevision: z.string().optional(),
  expectedRevision: z.string().nullable().optional(),
});
export type WorkspaceSnapshotPayload = z.infer<typeof workspaceSnapshotPayloadSchema>;

export const workspacePatchRequestSchema = z
  .object({
    upsertTrack: z
      .object({
        session: workspaceSessionSchema,
        sortOrder: z.number().int().min(0).optional(),
      })
      .strict()
      .optional(),
    deleteTrackId: z.string().min(1).optional(),
    upsertTurn: z
      .object({
        trackId: z.string().min(1),
        turn: workspaceTurnSchema,
        seq: z.number().int().min(0).optional(),
      })
      .strict()
      .optional(),
    deleteTurn: z
      .object({
        trackId: z.string().min(1),
        turnId: z.string().min(1),
      })
      .strict()
      .optional(),
    setDraft: z
      .object({
        trackId: z.string().min(1),
        text: z.string(),
      })
      .strict()
      .optional(),
    preferences: z.record(z.string(), z.unknown()).optional(),
    expectedRevision: z.string().nullable().optional(),
  })
  .strict();

export const workspaceWriteRequestSchema = z.union([
  z.object({ workspace: workspaceSnapshotPayloadSchema }).strict(),
  workspaceSnapshotPayloadSchema.strict(),
]);

export const workspaceGetResponseSchema = z.object({
  storage: z.literal("sqlite"),
  hasData: z.boolean(),
  workspace: workspaceSnapshotPayloadSchema,
});

export const workspaceTrackTurnsResponseSchema = z.object({
  storage: z.literal("sqlite"),
  trackId: z.string(),
  turns: z.array(workspaceTurnSchema),
});

export const learnerProfileSchema = z
  .object({
    name: z.string(),
    focusTopics: z.array(z.string()),
    level: z.string(),
    analogyDomain: z.string(),
    frictionLevel: z.string(),
    defaultMode: learningModeSchema,
    responseStyle: z.string(),
    customInstructions: z.string(),
    customSystemPrompt: z.string().optional(),
    onboardingCompleted: z.boolean(),
    updatedAt: z.string(),
  })
  .partial();

export const profilePostRequestSchema = z.object({
  profile: learnerProfileSchema,
});

const conceptNodePayloadSchema = z
  .object({
    id: z.string(),
    label: z.string(),
    summary: z.string().optional(),
    mastery: z.enum(["introduced", "practiced", "mastered", "gap"]).optional(),
  })
  .catchall(z.unknown());
const conceptEdgePayloadSchema = z
  .object({
    source: z.string(),
    target: z.string(),
  })
  .catchall(z.unknown());

export const knowledgeGraphPostRequestSchema = z.object({
  graph: z.object({
    version: z.number().optional(),
    updatedAt: z.string().optional(),
    revision: z.string().optional(),
    nodes: z.array(conceptNodePayloadSchema).optional(),
    edges: z.array(conceptEdgePayloadSchema).optional(),
  }),
  deletedNodeIds: z.array(z.string().min(1).max(128)).max(200).optional(),
  deletedEdgeKeys: z.array(z.string().min(1).max(300)).max(200).optional(),
});

export const projectBrowseRequestSchema = z.object({
  path: z.string().optional(),
  showHidden: z.boolean().optional(),
});

export const projectMkdirRequestSchema = z.object({
  parentPath: z.string().optional(),
  name: z.string().optional(),
});

export const projectInspectRequestSchema = z.object({
  path: z.string().optional(),
});

export const projectTracksPostRequestSchema = z.object({
  projectPath: z.string(),
  sessions: z.array(z.unknown()).optional(),
  turnsByTrack: z.record(z.string(), z.array(z.unknown())).optional(),
});


export const projectNotesQuerySchema = z.object({
  path: z.string().optional(),
});

export const projectNotesDeleteQuerySchema = z.object({
  path: z.string().optional(),
  name: z.string().trim().min(1).max(200),
});


export { WORKSPACE_RPC_VERSION } from "./wire-version";

export const rpcRequestEnvelopeSchema = z.object({
  id: z.union([z.string(), z.number()]),
  method: z.string().min(1),
  protocolVersion: z.number().int().positive().optional(),
  params: z.unknown().optional(),
});


export const rpcTurnEventNotificationSchema = z.object({
  turnId: z.string(),
  seq: z.number(),
  event: z.string(),
  data: z.unknown(),
});

export const rpcTurnEndNotificationSchema = z.object({
  turnId: z.string(),
  status: z.enum(["done", "error"]),
});

export const rpcTurnsListParamsSchema = z.object({
  trackId: z.string().optional(),
  activeOnly: z.boolean().optional(),
});

export const rpcTurnResumeParamsSchema = z.object({
  turnId: z.string().min(1),
  cursor: z.number().optional(),
});

export const rpcTurnDetachParamsSchema = z.object({
  turnId: z.string().min(1),
});

export const rpcWorkspaceGetParamsSchema = z.object({
  lazyTurns: z.boolean().optional(),
});

export const rpcWorkspaceTrackTurnsParamsSchema = z.object({
  trackId: z.string().min(1),
});

export const releaseQuerySchema = z.object({
  check: z.enum(["0", "1"]).optional(),
});

export const projectTracksQuerySchema = z.object({
  path: z.string().optional(),
});

export const projectCheckpointsQuerySchema = z.object({
  path: z.string().min(1),
  limit: z.string().optional(),
});

export const checkpointCreateRequestSchema = z.object({
  projectPath: z.string().min(1),
  trackId: z.string().optional(),
  turnId: z.string().optional(),
  label: z.string().max(200).optional(),
});

export const checkpointRevertRequestSchema = z.object({
  projectPath: z.string().min(1),
  checkpointId: z.string().min(1),
});

export const searchQuerySchema = z.object({
  q: z.string().trim().min(1).max(200),
  limit: z.coerce.number().int().min(1).max(50).optional(),
});

export const reviewGradeRequestSchema = z.object({
  projectId: z.string().min(1).max(256).optional(),
  conceptId: z.string().trim().min(1).max(128),
  rating: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
  confidence: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]).optional(),
  note: z.string().max(400).optional(),
  usedHint: z.boolean().optional(),
});
