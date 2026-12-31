type NoteOpenListener = (filename: string) => void;

const listeners = new Set<NoteOpenListener>();

/**
 * Extracts a safe study-note `.md` filename from an agent-generated Markdown link
 * such as `.mellon/notes/foo.md`, `/Users/.../.mellon/notes/foo.md`,
 * `file:///.../.mellon/notes/foo.md`, or a relative `foo.md` link.
 */
export function extractStudyNoteFilename(href: string): string | null {
  const trimmed = href.trim();
  if (!trimmed || trimmed.startsWith("#")) return null;
  if (/^(?:https?|mailto|tel|javascript|data):/i.test(trimmed)) return null;

  let candidate = trimmed;
  if (/^file:\/\//i.test(candidate)) {
    try {
      candidate = decodeURIComponent(new URL(candidate).pathname);
    } catch {
      return null;
    }
  } else {
    try {
      candidate = decodeURIComponent(candidate.split(/[?#]/)[0] ?? "");
    } catch {
      candidate = candidate.split(/[?#]/)[0] ?? "";
    }
  }

  const normalized = candidate.replace(/\\/g, "/");
  // Match explicit `.mellon/notes/<name>.md` or `~/.mellon/notes/<name>.md`
  const mellonNotesMatch = normalized.match(/(?:^|\/)\.mellon\/notes\/([^/]+\.md)$/i);
  if (mellonNotesMatch) {
    const name = mellonNotesMatch[1];
    return isSafeNoteName(name) ? name : null;
  }

  // Match bare relative markdown filename like `qa-test-rlhf-stages.md` or `./qa-test-rlhf-stages.md`
  const bareMatch = normalized.match(/^(?:\.\/)?([^/]+\.md)$/i);
  if (bareMatch) {
    const name = bareMatch[1];
    return isSafeNoteName(name) ? name : null;
  }

  return null;
}

function isSafeNoteName(name: string): boolean {
  if (!name || name.includes("\0") || name.includes("/") || name.includes("\\")) return false;
  if (name === "." || name === ".." || name.includes("..")) return false;
  return /\.md$/i.test(name);
}

/** True for non-web, non-anchor hrefs (relative paths or file:// URLs) that must not open in an external browser tab. */
export function isLocalOrRelativeHref(href: string): boolean {
  const trimmed = href.trim();
  if (!trimmed || trimmed.startsWith("#")) return false;
  if (/^(?:https?|mailto|tel):/i.test(trimmed)) return false;
  return true;
}

export function openStudyNote(filename: string): boolean {
  if (listeners.size === 0) return false;
  for (const listener of listeners) {
    listener(filename);
  }
  return true;
}

export function subscribeStudyNoteOpen(listener: NoteOpenListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
