type LabSubmitHandler = (promptText: string) => void;
const labSubscribers = new Set<LabSubmitHandler>();

export function subscribeLabSubmission(handler: LabSubmitHandler): () => void {
  labSubscribers.add(handler);
  return () => {
    labSubscribers.delete(handler);
  };
}

export function emitLabSubmission(promptText: string): boolean {
  if (labSubscribers.size === 0) return false;
  for (const fn of labSubscribers) fn(promptText);
  return true;
}
