"use client";

import * as React from "react";
import { ArrowUp, ChevronRight, Folder, FolderPlus, Home, Search } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function AddProjectDialog({
  open,
  onOpenChange,
  onAddProject,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAddProject: (dirPath: string) => Promise<void>;
}) {
  const [projectPathInput, setProjectPathInput] = React.useState("");
  const [projectError, setProjectError] = React.useState("");
  const [addingProject, setAddingProject] = React.useState(false);
  const browseRequest = React.useRef(0);
  const [browsing, setBrowsing] = React.useState(false);
  const [browseParent, setBrowseParent] = React.useState<string | null>(null);
  const [browseHome, setBrowseHome] = React.useState<string>("~");
  const [browseShowHidden, setBrowseShowHidden] = React.useState(false);
  const [browseFilter, setBrowseFilter] = React.useState("");
  const [creatingFolder, setCreatingFolder] = React.useState(false);
  const [newFolderName, setNewFolderName] = React.useState("");
  const [browseDirs, setBrowseDirs] = React.useState<
    Array<{ name: string; path: string; hasAgentsOrGit: boolean; hasSkills: boolean }>
  >([]);

  const loadDirectory = React.useCallback(
    async (targetPath: string, showHidden = browseShowHidden) => {
      const request = ++browseRequest.current;
      setBrowsing(true);
      setProjectError("");
      try {
        const res = await fetch("/api/projects/browse", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ path: targetPath, showHidden }),
        });
        const data = (await res.json().catch(() => null)) as {
          currentPath?: string;
          homePath?: string;
          parentPath?: string | null;
          directories?: Array<{
            name: string;
            path: string;
            hasAgentsOrGit: boolean;
            hasSkills: boolean;
          }>;
          error?: string;
        } | null;
        if (request !== browseRequest.current) return;
        if (!res.ok || !data?.currentPath) {
          throw new Error(data?.error || "Could not open folder.");
        }
        setProjectPathInput(data.currentPath);
        setBrowseParent(data.parentPath ?? null);
        if (data.homePath) setBrowseHome(data.homePath);
        setBrowseDirs(Array.isArray(data.directories) ? data.directories : []);
        setBrowseFilter("");
      } catch (err) {
        if (request === browseRequest.current) setProjectError(err instanceof Error ? err.message : "Could not open folder.");
      } finally {
        if (request === browseRequest.current) setBrowsing(false);
      }
    },
    [browseShowHidden],
  );

  React.useEffect(() => {
    if (!open) return;
    void loadDirectory(projectPathInput || "~", browseShowHidden);
    return () => { ++browseRequest.current; };
    // Re-run only when opening the dialog or toggling hidden files.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, browseShowHidden]);

  const filteredBrowseDirs = React.useMemo(() => {
    const q = browseFilter.trim().toLowerCase();
    if (!q) return browseDirs;
    return browseDirs.filter((d) => d.name.toLowerCase().includes(q));
  }, [browseDirs, browseFilter]);

  const handleCreateFolder = async () => {
    const trimmed = newFolderName.trim();
    if (!trimmed) return;
    const request = ++browseRequest.current;
    setBrowsing(true);
    setProjectError("");
    try {
      const res = await fetch("/api/projects/mkdir", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ parentPath: projectPathInput || browseHome, name: trimmed }),
      });
      const data = (await res.json().catch(() => null)) as {
        path?: string;
        error?: string;
      } | null;
      if (request !== browseRequest.current) return;
      if (!res.ok || !data?.path) {
        throw new Error(data?.error || "Could not create folder.");
      }
      setNewFolderName("");
      setCreatingFolder(false);
      await loadDirectory(data.path);
    } catch (err) {
      if (request !== browseRequest.current) return;
      setProjectError(err instanceof Error ? err.message : "Could not create folder.");
      setBrowsing(false);
    }
  };

  const submitAddProject = async (pathOverride?: string) => {
    const trimmed = (pathOverride ?? projectPathInput).trim();
    if (!trimmed) return;
    setAddingProject(true);
    setProjectError("");
    try {
      await onAddProject(trimmed);
      setProjectPathInput("");
      setBrowseFilter("");
      onOpenChange(false);
    } catch (err) {
      setProjectError(err instanceof Error ? err.message : "Could not add project.");
    } finally {
      setAddingProject(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        onOpenChange(nextOpen);
        if (!nextOpen) {
          setProjectError("");
          setBrowseFilter("");
        }
      }}
    >
    <DialogContent
        showCloseButton
        className="flex max-h-[82vh] max-w-[540px] flex-col gap-0 overflow-hidden rounded-xl border border-line bg-panel p-0 text-ink sm:max-w-[540px]"
      >
        <DialogHeader className="border-b border-line px-5 py-4">
          <DialogTitle className="text-[15px]">Add project</DialogTitle>
          <DialogDescription className="text-[12px] text-dim">
            Choose a local folder. Mellon loads AGENTS.md, CLAUDE.md, SKILLS.md, and
            .agents/skills automatically.
          </DialogDescription>
        </DialogHeader>

        <form
          onSubmit={(event) => {
            event.preventDefault();
            void loadDirectory(projectPathInput || "~");
          }}
          className="flex items-center gap-1.5 border-b border-line px-3 py-2.5"
        >
          <button
            type="button"
            disabled={!browseParent || browsing}
            onClick={() => browseParent && void loadDirectory(browseParent)}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-line bg-canvas text-dim transition-colors hover:bg-panel-2 hover:text-ink disabled:opacity-40"
            title="Parent folder"
            aria-label="Parent folder"
          >
            <ArrowUp className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={browsing}
            onClick={() => void loadDirectory(browseHome)}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-line bg-canvas text-dim transition-colors hover:bg-panel-2 hover:text-ink disabled:opacity-40"
            title="Home folder"
            aria-label="Home folder"
          >
            <Home className="h-3.5 w-3.5" />
          </button>
          <input
            value={projectPathInput}
            aria-label="Project folder"
            onChange={(event) => {
              ++browseRequest.current;
              setBrowsing(false);
              setProjectPathInput(event.target.value);
            }}
            placeholder="~/projects/my-repo"
            className="h-8 min-w-0 flex-1 rounded-md border border-line bg-canvas px-2.5 font-mono text-[11.5px] text-ink outline-none focus:border-line-strong"
          />
          <Button
            type="submit"
            variant="outline"
            size="sm"
            disabled={browsing}
            className="h-8 shrink-0 text-[11.5px]"
          >
            Go
          </Button>
        </form>

        <div className="flex items-center justify-between gap-2 border-b border-line px-3 py-2">
          <div className="relative flex min-w-0 flex-1 items-center">
            <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-dim" />
            <input
              value={browseFilter}
              onChange={(event) => setBrowseFilter(event.target.value)}
              aria-label="Filter folders"
              placeholder="Filter folders…"
              className="h-7 w-full rounded-md bg-transparent pl-8 pr-2 text-[12px] text-ink outline-none placeholder:text-dim/70"
            />
          </div>
          <button
            type="button"
            onClick={() => {
              setCreatingFolder((v) => !v);
              setProjectError("");
            }}
            className={cn(
              "inline-flex shrink-0 items-center gap-1 rounded-md border px-2 py-1 text-[11px] transition-colors",
              creatingFolder
                ? "border-brand bg-brand-soft font-medium text-ink"
                : "border-line bg-canvas text-dim hover:bg-panel-2 hover:text-ink",
            )}
          >
            <FolderPlus className="h-3 w-3" />
            New folder
          </button>
          <button
            type="button"
            onClick={() => setBrowseShowHidden((v) => !v)}
            className={cn(
              "shrink-0 rounded-md px-2 py-1 text-[11px] transition-colors",
              browseShowHidden
                ? "bg-panel-2 font-medium text-ink"
                : "text-dim hover:bg-panel-2 hover:text-ink",
            )}
          >
            {browseShowHidden ? "Dotfiles on" : "Dotfiles"}
          </button>
        </div>

        {creatingFolder && (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void handleCreateFolder();
            }}
            className="flex items-center gap-2 border-b border-line bg-canvas/50 px-3 py-2"
          >
            <input
              autoFocus
              value={newFolderName}
              onChange={(event) => setNewFolderName(event.target.value)}
              aria-label="New folder name"
              placeholder="New folder name…"
              className="h-7 min-w-0 flex-1 rounded-md border border-line bg-panel px-2.5 text-[12px] text-ink outline-none focus:border-line-strong"
            />
            <Button
              type="submit"
              variant="accent"
              size="sm"
              disabled={!newFolderName.trim() || browsing}
              className="h-7 text-[11px]"
            >
              Create
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setCreatingFolder(false);
                setNewFolderName("");
              }}
              className="h-7 text-[11px]"
            >
              Cancel
            </Button>
          </form>
        )}

        <div className="min-h-[220px] max-h-[300px] flex-1 overflow-y-auto px-2 py-2">
          {projectError ? (
            <p className="px-3 py-6 text-center text-[12px] text-danger">{projectError}</p>
          ) : browsing ? (
            <p className="px-3 py-6 text-center text-[12px] text-dim">Loading folders…</p>
          ) : filteredBrowseDirs.length === 0 ? (
            <p className="px-3 py-6 text-center text-[12px] text-dim">
              {browseFilter ? "No matching subfolders." : "No subfolders here."}
            </p>
          ) : (
            <div className="space-y-0.5">
              {filteredBrowseDirs.map((dir) => (
                <button
                  key={dir.path}
                  type="button"
                  onClick={() => void loadDirectory(dir.path)}
                  className="group flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-[12.5px] transition-colors hover:bg-panel-2"
                >
                  <Folder
                    className={cn(
                      "h-4 w-4 shrink-0",
                      dir.hasAgentsOrGit ? "text-brand" : "text-dim",
                    )}
                  />
                  <span className="min-w-0 flex-1 truncate text-ink">{dir.name}</span>
                  {dir.hasSkills && (
                    <span className="shrink-0 rounded border border-line bg-canvas px-1.5 py-0.5 font-mono text-[9.5px] text-brand">
                      skills
                    </span>
                  )}
                  {dir.hasAgentsOrGit && !dir.hasSkills && (
                    <span className="shrink-0 rounded border border-line bg-canvas px-1.5 py-0.5 font-mono text-[9.5px] text-dim">
                      project
                    </span>
                  )}
                  <ChevronRight className="h-3.5 w-3.5 shrink-0 text-dim/50 transition-transform group-hover:translate-x-0.5 group-hover:text-dim" />
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-line bg-panel px-4 py-3">
          <span className="min-w-0 truncate font-mono text-[11px] text-dim">
            {projectPathInput || "~"}
          </span>
          <div className="flex shrink-0 items-center gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="accent"
              size="sm"
              disabled={!projectPathInput.trim() || addingProject || browsing}
              onClick={() => void submitAddProject()}
            >
              {addingProject ? "Adding…" : "Use this folder"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
