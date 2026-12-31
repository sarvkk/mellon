"use client";

import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import * as React from "react";
import dynamic from "next/dynamic";
import ReactMarkdown, { defaultUrlTransform } from "react-markdown";
import remarkGfm from "remark-gfm";
import { Check, ChevronDown, ChevronUp, Copy, ExternalLink, PenTool } from "lucide-react";
import { toast } from "sonner";
import { visibleAnswerMarkdown } from "@/lib/answer-markdown";
import { openImageAnnotator } from "@/lib/image-annotator-bus";
import {
  extractStudyNoteFilename,
  isLocalOrRelativeHref,
  openStudyNote,
} from "@/lib/note-link-bus";
import {
  extractLocalImagePath,
  getLocalMediaBasename,
  isLocalMediaUrl,
  toLocalMediaUrl,
} from "@/lib/local-media";
import {
  preprocessStreamingMarkdown,
  splitMarkdownBlocks,
} from "@/lib/markdown-preprocess";
import { hasHumanTodoMarkers, parseCrucibleLabBlock } from "@/lib/interactive-labs";
import { SandboxedMicroSim } from "./SandboxedMicroSim";
import { CrucibleRefereeLab, HumanTodoLab } from "./InteractiveLabBlock";

const MathMarkdownBlock = dynamic(() => import("./MathMarkdownBlock"), {
  ssr: false,
  loading: () => null,
});

const MathCodeMarkdownBlock = dynamic(() => import("./MathCodeMarkdownBlock"), {
  ssr: false,
  loading: () => null,
});

const CodeMarkdownBlock = dynamic(() => import("./CodeMarkdownBlock"), {
  ssr: false,
  loading: () => null,
});

function preprocessMarkdown(raw: string, isStreaming: boolean): string {
  return preprocessStreamingMarkdown(visibleAnswerMarkdown(raw, isStreaming), isStreaming);
}

function extractText(node: React.ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(extractText).join("");
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) {
    return extractText(node.props.children);
  }
  return "";
}

const COLLAPSE_LINE_THRESHOLD = 46;

const STUDY_NOTE_HREF_PREFIX = "#mellon-note:";

function markdownUrlTransform(url: string): string {
  const localPath = extractLocalImagePath(url);
  if (localPath) return toLocalMediaUrl(localPath);
  const noteName = extractStudyNoteFilename(url);
  if (noteName) return `${STUDY_NOTE_HREF_PREFIX}${encodeURIComponent(noteName)}`;
  return defaultUrlTransform(url);
}

const InlineImage = React.memo(function InlineImage({
  src,
  alt,
}: {
  src?: string;
  alt?: string;
}) {
  const [failedSrc, setFailedSrc] = React.useState<string | null>(null);

  if (!src) return null;

  const failed = failedSrc === src;
  const label = (alt && alt.trim()) || getLocalMediaBasename(src) || "Image";

  if (failed) {
    return (
      <a
        href={src}
        target="_blank"
        rel="noreferrer"
        className="inline-flex items-center gap-1 text-brand underline decoration-brand/40 underline-offset-4 transition-colors hover:decoration-brand"
      >
        <span>{label}</span>
        <ExternalLink className="h-3 w-3 shrink-0 opacity-70" />
      </a>
    );
  }

  const handleOpenAnnotator = () => {
    const opened = openImageAnnotator({ src, alt: label });
    if (!opened) {
      window.open(src, "_blank", "noopener,noreferrer");
    }
  };

  return (
    <span className="my-2.5 block w-fit max-w-full overflow-hidden rounded-lg border border-line bg-panel">
      <button
        type="button"
        onClick={handleOpenAnnotator}
        title={`Click to view and annotate ${label}`}
        className="group relative block cursor-zoom-in bg-panel-2/30 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
      >
        <img
          src={src}
          alt={label}
          loading="lazy"
          decoding="async"
          onError={() => setFailedSrc(src)}
          className="block max-h-[480px] w-auto max-w-full object-contain"
        />
      </button>
      <span className="flex items-center justify-between gap-3 border-t border-line bg-panel-2/50 px-3 py-1.5 text-[11.5px] text-dim">
        <span className="truncate font-mono">{label}</span>
        <span className="flex shrink-0 items-center gap-2.5">
          <button
            type="button"
            onClick={handleOpenAnnotator}
            className="inline-flex items-center gap-1 text-dim transition-colors hover:text-ink"
          >
            <PenTool className="h-3 w-3" />
            <span>Annotate</span>
          </button>
          <a
            href={src}
            target="_blank"
            rel="noreferrer"
            title="Open in new tab"
            className="inline-flex items-center gap-1 text-dim transition-colors hover:text-ink"
          >
            <ExternalLink className="h-3 w-3" />
          </a>
        </span>
      </span>
    </span>
  );
});

function CodeBlock({
  language,
  codeText,
  children,
}: {
  language: string;
  codeText: string;
  children: React.ReactNode;
}) {
  const [copied, setCopied] = React.useState(false);
  const lineCount = React.useMemo(
    () => (codeText ? codeText.split("\n").length : 0),
    [codeText],
  );
  const isLong = lineCount > COLLAPSE_LINE_THRESHOLD;
  const [collapsed, setCollapsed] = React.useState(false);

  const handleCopy = () => {
    navigator.clipboard.writeText(codeText).then(
      () => {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1500);
      },
      () => toast.error("Could not copy code"),
    );
  };

  return (
    <div className="my-3 overflow-hidden rounded-lg border border-line bg-panel">
      <div className="flex items-center justify-between gap-2 border-b border-line bg-panel-2/60 px-3 py-1.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className="font-mono text-[11px] font-medium text-dim">{language || "code"}</span>
          {lineCount > 1 && (
            <span className="font-mono text-[10px] tabular-nums text-dim">
              {lineCount} lines
            </span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {isLong && (
            <button
              type="button"
              onClick={() => setCollapsed((c) => !c)}
              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-dim transition-colors hover:bg-panel-2 hover:text-ink"
            >
              {collapsed ? <ChevronDown className="h-3 w-3" /> : <ChevronUp className="h-3 w-3" />}
              <span>{collapsed ? "Expand" : "Collapse"}</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-dim transition-colors hover:bg-panel-2 hover:text-ink"
          >
            {copied ? (
              <Check className="h-3 w-3 text-ok" />
            ) : (
              <Copy className="h-3 w-3" />
            )}
            <span className={copied ? "text-ok" : undefined}>{copied ? "Copied" : "Copy"}</span>
          </button>
        </div>
      </div>
      {!collapsed && (
        <pre
          className="overflow-x-auto px-3.5 py-3 font-mono leading-relaxed text-ink"
          style={{
            fontSize: "var(--mono-size, 12.5px)",
            whiteSpace: "var(--code-wrap, pre)",
          }}
        >
          {children}
        </pre>
      )}
    </div>
  );
}

const PLAIN_REMARK_PLUGINS = [remarkGfm];

const MARKDOWN_COMPONENTS: Parameters<typeof ReactMarkdown>[0]["components"] = {
  h1: ({ children }) => (
    <h1 className="pt-3 text-[19px] font-semibold tracking-tight text-ink">{children}</h1>
  ),
  h2: ({ children }) => (
    <h2 className="pt-2.5 text-[17px] font-semibold tracking-tight text-ink">{children}</h2>
  ),
  h3: ({ children }) => <h3 className="pt-2 text-[15px] font-semibold text-ink">{children}</h3>,
  h4: ({ children }) => <h4 className="pt-1.5 text-[14px] font-semibold text-ink">{children}</h4>,
  p: ({ children }) => <p className="leading-[1.68] text-ink">{children}</p>,
  ul: ({ children }) => (
    <ul className="list-disc space-y-1.5 pl-5 marker:text-dim/80">{children}</ul>
  ),
  ol: ({ children }) => (
    <ol className="list-decimal space-y-1.5 pl-5 marker:text-dim/80">{children}</ol>
  ),
  li: ({ children }) => <li className="leading-[1.68] text-ink">{children}</li>,
  blockquote: ({ children }) => (
    <blockquote className="rounded-md bg-panel-2/60 py-2 pr-3 pl-3.5 text-[14px] leading-6 text-dim">
      {children}
    </blockquote>
  ),
  hr: () => <hr className="my-4 border-line" />,
  a: ({ href, children }) => {
    if (href && isLocalMediaUrl(href)) {
      const label = extractText(children).trim() || getLocalMediaBasename(href);
      return <InlineImage src={href} alt={label} />;
    }
    if (href) {
      const noteName = href.startsWith(STUDY_NOTE_HREF_PREFIX)
        ? decodeURIComponent(href.slice(STUDY_NOTE_HREF_PREFIX.length))
        : extractStudyNoteFilename(href);
      if (noteName) {
        return (
          <Tooltip>
            <TooltipTrigger
              render={<button type="button" />}
              onClick={() => {
                if (!openStudyNote(noteName)) {
                  toast.info(`Open Study Notes to view ${noteName}`);
                }
              }}
              className="inline cursor-pointer text-brand underline decoration-brand/40 underline-offset-4 transition-colors hover:decoration-brand"
            >
              {children}
            </TooltipTrigger>
            <TooltipContent>Open {noteName} in Study Notes</TooltipContent>
          </Tooltip>
        );
      }
      if (isLocalOrRelativeHref(href)) {
        return (
          <Tooltip>
            <TooltipTrigger
              render={<span tabIndex={0} />}
              className="rounded border border-line/70 bg-panel-2/70 px-1 py-0.5 font-mono text-[0.88em] text-ink"
            >
              {children}
            </TooltipTrigger>
            <TooltipContent className="break-all">Local path: {href}</TooltipContent>
          </Tooltip>
        );
      }
    }
    return (
      <a
        href={href}
        target="_blank"
        rel="noreferrer"
        className="text-brand underline decoration-brand/40 underline-offset-4 transition-colors hover:decoration-brand"
      >
        {children}
      </a>
    );
  },
  img: ({ src, alt }) => (
    <InlineImage src={typeof src === "string" ? src : undefined} alt={alt} />
  ),
  table: ({ children }) => (
    <div className="my-3 overflow-x-auto rounded-lg border border-line">
      <table className="w-full border-collapse text-left text-[13px]">{children}</table>
    </div>
  ),
  thead: ({ children }) => (
    <thead className="border-b border-line bg-panel-2/60 text-[12px] font-medium text-dim">
      {children}
    </thead>
  ),
  tbody: ({ children }) => <tbody className="divide-y divide-line">{children}</tbody>,
  tr: ({ children }) => <tr className="transition-colors hover:bg-panel-2/30">{children}</tr>,
  th: ({ children }) => <th className="px-3 py-2 font-medium text-ink">{children}</th>,
  td: ({ children }) => <td className="px-3 py-2 text-ink tabular-nums">{children}</td>,
  pre: ({ children }) => {
    const child = React.Children.toArray(children)[0];
    let language = "";
    let codeText = "";
    if (React.isValidElement<{ className?: string; children?: React.ReactNode }>(child)) {
      const cls = child.props.className || "";
      const match = cls.match(/language-([\w+-]+)/);
      if (match) language = match[1];
      codeText = extractText(child.props.children).replace(/\n$/, "");
    } else {
      codeText = extractText(children).replace(/\n$/, "");
    }
    const lowerLang = language.toLowerCase();
    if (lowerLang === "mellon-sim" || lowerLang === "html-sim") {
      return <SandboxedMicroSim codeText={codeText} />;
    }
    if (lowerLang === "mellon-lab") {
      const parsedLab = parseCrucibleLabBlock(codeText);
      if (parsedLab) {
        return <CrucibleRefereeLab spec={parsedLab} />;
      }
    }
    if (hasHumanTodoMarkers(codeText)) {
      return <HumanTodoLab language={language} codeText={codeText} />;
    }
    return (
      <CodeBlock language={language} codeText={codeText}>
        {children}
      </CodeBlock>
    );
  },
  code: ({ className, children, ...props }) => {
    const isBlock = Boolean(className && /(?:language-|hljs)/.test(className));
    if (isBlock) {
      return (
        <code className={className} {...props}>
          {children}
        </code>
      );
    }
    return (
      <code
        className="rounded border border-line/70 bg-panel-2/80 px-1.5 py-0.5 font-mono text-[0.86em] text-ink"
        {...props}
      >
        {children}
      </code>
    );
  },
};

const HAS_MATH_RE = /(?:\$\$[\s\S]+?\$\$|\$[^\s$](?:[^$\n]*?[^\s$])?\$)/;
const HAS_FENCE_RE = /```/;

const MemoizedMarkdownBlock = React.memo(function MemoizedMarkdownBlock({
  content,
  deferHighlight,
}: {
  content: string;
  deferHighlight: boolean;
}) {
  const hasMath = content.includes("$") && HAS_MATH_RE.test(content);
  const hasCode = !deferHighlight && HAS_FENCE_RE.test(content);

  if (hasMath && hasCode) {
    return (
      <MathCodeMarkdownBlock
        content={content}
        components={MARKDOWN_COMPONENTS}
        urlTransform={markdownUrlTransform}
      />
    );
  }

  if (hasMath) {
    return (
      <MathMarkdownBlock
        content={content}
        components={MARKDOWN_COMPONENTS}
        urlTransform={markdownUrlTransform}
      />
    );
  }

  if (hasCode) {
    return (
      <CodeMarkdownBlock
        content={content}
        components={MARKDOWN_COMPONENTS}
        urlTransform={markdownUrlTransform}
      />
    );
  }

  return (
    <ReactMarkdown
      remarkPlugins={PLAIN_REMARK_PLUGINS}
      components={MARKDOWN_COMPONENTS}
      urlTransform={markdownUrlTransform}
    >
      {content}
    </ReactMarkdown>
  );
});

export const MarkdownBody = React.memo(function MarkdownBody({
  markdown,
  isStreaming,
}: {
  markdown: string;
  isStreaming: boolean;
}) {
  const blocks = React.useMemo(() => {
    if (!markdown) return [] as string[];
    return splitMarkdownBlocks(preprocessMarkdown(markdown, isStreaming));
  }, [markdown, isStreaming]);

  const lastIndex = blocks.length - 1;

  return (
    <div className="reading-prose space-y-3 text-[14.5px] leading-[1.68] text-ink">
      {blocks.map((block, idx) => (
        <MemoizedMarkdownBlock
          key={idx}
          content={block}
          deferHighlight={isStreaming && idx === lastIndex}
        />
      ))}
      {isStreaming && (
        <span className="inline-block h-4 w-[2px] animate-pulse bg-brand align-middle motion-reduce:animate-none" />
      )}
    </div>
  );
});

export default MarkdownBody;
