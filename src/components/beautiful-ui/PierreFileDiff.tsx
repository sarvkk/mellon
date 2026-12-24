"use client";

import * as React from "react";
import { FileDiff, File as PierreFile } from "@pierre/diffs/react";
import { parseDiffFromFile } from "@pierre/diffs";

export interface PierreFileDiffProps {
  filename: string;
  language?: string;
  code: string;
  diff?: string;
  mode: "code" | "split" | "unified";
}

function reconstructFilesFromDiff(diff: string): { oldText: string; newText: string } {
  const oldLines: string[] = [];
  const newLines: string[] = [];
  let sawHunk = false;
  for (const raw of diff.split("\n")) {
    if (
      raw.startsWith("diff --git ") ||
      raw.startsWith("index ") ||
      raw.startsWith("--- ") ||
      raw.startsWith("+++ ")
    ) {
      continue;
    }
    if (raw.startsWith("@@")) {
      sawHunk = true;
      continue;
    }
    if (!sawHunk && raw && !raw.startsWith("+") && !raw.startsWith("-") && !raw.startsWith(" ")) {
      // Non-unified diff text: fall back to displaying it as the new content.
      continue;
    }
    if (raw.startsWith("+")) {
      newLines.push(raw.slice(1));
    } else if (raw.startsWith("-")) {
      oldLines.push(raw.slice(1));
    } else if (raw.startsWith(" ")) {
      oldLines.push(raw.slice(1));
      newLines.push(raw.slice(1));
    } else if (raw.length > 0) {
      oldLines.push(raw);
      newLines.push(raw);
    }
  }
  return { oldText: oldLines.join("\n"), newText: newLines.join("\n") };
}

export default function PierreFileDiff({
  filename,
  code,
  diff,
  mode,
}: PierreFileDiffProps) {
  const [isDark, setIsDark] = React.useState(false);
  React.useEffect(() => {
    const read = () => setIsDark(document.documentElement.classList.contains("dark"));
    read();
    const observer = new MutationObserver(read);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => observer.disconnect();
  }, []);

  const baseOptions = React.useMemo(
    () => ({
      theme: { light: "github-light", dark: "github-dark" } as Record<"light" | "dark", string>,
      themeType: (isDark ? "dark" : "light") as "dark" | "light",
      overflow: "scroll" as const,
      disableFileHeader: true,
    }),
    [isDark],
  );

  const diffMetadata = React.useMemo(() => {
    if (mode === "code" || !diff) return null;
    const { oldText, newText } = reconstructFilesFromDiff(diff);
    try {
      return parseDiffFromFile(
        { name: filename, contents: oldText },
        { name: filename, contents: newText },
      );
    } catch {
      return null;
    }
  }, [mode, diff, filename]);

  if (mode !== "code" && diffMetadata) {
    return (
      <FileDiff
        fileDiff={diffMetadata}
        options={{
          ...baseOptions,
          diffStyle: mode === "split" ? "split" : "unified",
        }}
        disableWorkerPool
      />
    );
  }

  return (
    <PierreFile
      file={{ name: filename, contents: code }}
      options={baseOptions}
      disableWorkerPool
    />
  );
}
