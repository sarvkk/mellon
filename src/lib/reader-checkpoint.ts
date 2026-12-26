import { extractConceptsFromAnswer } from "./knowledge-graph";

export function passedReaderCheckpoint(answer: string, anchor: string): boolean {
  const concepts = extractConceptsFromAnswer(answer).extracted?.concepts ?? [];
  if (concepts.some(c => c.outcome === "gap" || c.mastery === "gap")) return false;
  const prefix = "[" + anchor + "]";
  return concepts.some(c =>
    (c.outcome === "recalled" || c.outcome === "transferred") &&
    c.evidence?.startsWith(prefix) && c.evidence.slice(prefix.length).trim().length > 0
  );
}
