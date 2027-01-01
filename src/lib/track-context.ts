import { visibleAnswerMarkdown } from "./answer-markdown";
import type { HarnessTurn } from "./acp/protocol";
import type { StudySessionSummary } from "@/components/beautiful-ui/SidebarNav";

export function activeTrack(track: StudySessionSummary, now = Date.now()) {
  return !track.archived && !track.settled && !(Date.parse(track.snoozedUntil ?? "") > now);
}

export function trackTitle(prompt: string) {
  const title = prompt.replace(/^\/\w+\s*/, "").split("\n").find(line => line.trim())?.trim().replace(/\s+/g, " ");
  if (!title) return "New track";
  return title.length <= 64 ? title : title.slice(0, 63).replace(/\s+\S*$/, "").trimEnd() + "…";
}

// The workspace already persists turns and drafts. Derive the next action from
// those records so edits, forks and deletions cannot leave a stale copy behind.
export function trackContext(
  track: StudySessionSummary,
  turns: HarnessTurn[],
  draft = "",
  unloaded = false,
  turnCount = turns.length,
) {
  const last = turns.at(-1);
  const answer = visibleAnswerMarkdown(last?.answerMarkdown ?? "")
    .slice(-4000).replace(/```[\s\S]*?```/g, "");
  const question = answer.match(/[^.!?\n]+\?/g)?.at(-1)?.replace(/[*#>]/g, "").trim();
  const attempt = draft.trim() || (turns.length > 1 ? last?.prompt : "");
  const unfinished = unloaded
    ? Boolean(draft.trim())
    : Boolean(draft.trim() || question || last?.isStreaming || !answer || /^(Error:|Could not run )/.test(answer));
  return {
    // Identifies this return point whether or not the track's turns are loaded.
    returnKey: JSON.stringify([track.id, turnCount, Boolean(draft.trim())]),
    trackId: track.id, turnId: last?.id, title: track.title, mode: last?.learningMode,
    at: Date.parse(last?.createdAt ?? track.updatedAt) || 0,
    question, attempt, unfinished, hasDraft: Boolean(draft.trim()),
    action: draft.trim() ? "Finish draft" : question ? "Answer question" : "Continue track",
    search: [turns[0]?.prompt, last?.prompt, question, last?.learningMode].join(" ").toLowerCase(),
  };
}

export type TrackContext = ReturnType<typeof trackContext>;
