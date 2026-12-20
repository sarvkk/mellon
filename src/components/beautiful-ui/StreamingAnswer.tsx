"use client";

import * as React from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import rehypeHighlight from "rehype-highlight";
import { ExternalLink, Copy, Check, ArrowUpRight } from "lucide-react";
import { toast } from "sonner";
import type { SourceLink } from "@/lib/acp/protocol";

/**
 * Converts LaTeX \( ... \) and \[ ... \] delimiters to $...$ / $$...$$ outside code blocks
 * so both standard LaTeX delimiters and Markdown dollar delimiters render cleanly via KaTeX.
 */
function preprocessMarkdown(raw: string, isStreaming: boolean): string {
  // Split out fenced code blocks so we never alter code contents
  const parts = raw.split(/(```[\s\S]*?(?:```|$))/g);
  let out = parts
    .map((segment) => {
      if (segment.startsWith("```")) return segment;
      // Split out inline code spans
      const inlineParts = segment.split(/(`[^`\n]+`)/g);
      return inlineParts
        .map((sub) => {
          if (sub.startsWith("`") && sub.endsWith("`")) return sub;
          return sub
            .replace(/\\\[([\s\S]*?)\\\]/g, (_, expr: string) => `\n$$\n${expr.trim()}\n$$\n`)
            .replace(/\\\((.+?)\\\)/g, (_, expr: string) => `$${expr.trim()}$`);
        })
        .join("");
    })
    .join("");

  // While streaming, auto-close an open code fence so the code block renders immediately
  if (isStreaming) {
    const fenceCount = (out.match(/^```/gm) ?? []).length;
    if (fenceCount % 2 === 1) {
      out += "\n```";
    }
  }

  return out;
}

function extractText(node: React.ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(extractText).join("");
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) {
    return extractText(node.props.children);
  }
  return "";
}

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
      <div className="flex items-center justify-between border-b border-line bg-panel-2/60 px-3 py-1.5">
        <span className="font-mono text-[11px] text-dim">{language || "code"}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-dim transition-colors hover:bg-panel-2 hover:text-ink"
        >
          {copied ? (
            <>
              <Check className="h-3 w-3 text-ok" />
              <span className="text-ok">Copied</span>
            </>
          ) : (
            <>
              <Copy className="h-3 w-3" />
              <span>Copy</span>
            </>
          )}
        </button>
      </div>
      <pre
        className="overflow-x-auto px-3.5 py-3 font-mono leading-relaxed text-ink"
        style={{
          fontSize: "var(--mono-size, 12.5px)",
          whiteSpace: "var(--code-wrap, pre)",
        }}
      >
        {children}
      </pre>
    </div>
  );
}

const REMARK_PLUGINS = [remarkGfm, remarkMath];
const REHYPE_PLUGINS: Parameters<typeof ReactMarkdown>[0]["rehypePlugins"] = [
  [rehypeKatex, { strict: false, throwOnError: false }],
  [rehypeHighlight, { detect: true, ignoreMissing: true }],
];

export function StreamingAnswer({
  markdown,
  sources,
  followUps,
  isStreaming,
  onFollowUp,
}: {
  markdown: string;
  sources: SourceLink[];
  followUps: string[];
  isStreaming: boolean;
  onFollowUp: (prompt: string) => void;
}) {
  const [selectedText, setSelectedText] = React.useState("");

  const processed = React.useMemo(
    () => (markdown ? preprocessMarkdown(markdown, isStreaming) : ""),
    [markdown, isStreaming],
  );

  if (!markdown) return null;

  const handleMouseUp = () => {
    const sel = window.getSelection()?.toString().trim() || "";
    setSelectedText(sel.length > 8 ? sel.slice(0, 140) : "");
  };

  return (
    <div className="space-y-4" onMouseUp={handleMouseUp}>
      <div className="space-y-3 text-[14.5px] leading-7 text-ink">
        <ReactMarkdown
          remarkPlugins={REMARK_PLUGINS}
          rehypePlugins={REHYPE_PLUGINS}
          components={{
            h1: ({ children }) => (
              <h1 className="pt-3 text-[19px] font-semibold tracking-tight text-ink">
                {children}
              </h1>
            ),
            h2: ({ children }) => (
              <h2 className="pt-2.5 text-[17px] font-semibold tracking-tight text-ink">
                {children}
              </h2>
            ),
            h3: ({ children }) => (
              <h3 className="pt-2 text-[15px] font-semibold text-ink">{children}</h3>
            ),
            h4: ({ children }) => (
              <h4 className="pt-1.5 text-[14px] font-semibold text-ink">{children}</h4>
            ),
            p: ({ children }) => <p className="leading-7 text-ink">{children}</p>,
            ul: ({ children }) => (
              <ul className="list-disc space-y-1 pl-5 marker:text-dim">{children}</ul>
            ),
            ol: ({ children }) => (
              <ol className="list-decimal space-y-1 pl-5 marker:text-dim">{children}</ol>
            ),
            li: ({ children }) => <li className="leading-7 text-ink">{children}</li>,
            blockquote: ({ children }) => (
              <blockquote className="border-l-2 border-brand pl-3.5 text-[14px] leading-6 text-dim">
                {children}
              </blockquote>
            ),
            hr: () => <hr className="my-4 border-line" />,
            a: ({ href, children }) => (
              <a
                href={href}
                target="_blank"
                rel="noreferrer"
                className="text-brand underline decoration-brand/40 underline-offset-4 transition-colors hover:decoration-brand"
              >
                {children}
              </a>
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
            th: ({ children }) => <th className="px-3 py-2 font-medium text-ink">{children}</th>,
            td: ({ children }) => <td className="px-3 py-2 text-ink">{children}</td>,
            pre: ({ children }) => {
              const child = React.Children.toArray(children)[0];
              let language = "";
              let codeText = "";
              if (
                React.isValidElement<{ className?: string; children?: React.ReactNode }>(child)
              ) {
                const cls = child.props.className || "";
                const match = cls.match(/language-([\w+-]+)/);
                if (match) language = match[1];
                codeText = extractText(child.props.children).replace(/\n$/, "");
              } else {
                codeText = extractText(children).replace(/\n$/, "");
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
                  className="rounded bg-panel-2 px-1.5 py-0.5 font-mono text-[0.86em] text-ink"
                  {...props}
                >
                  {children}
                </code>
              );
            },
          }}
        >
          {processed}
        </ReactMarkdown>
        {isStreaming && (
          <span className="inline-block h-4 w-[2px] animate-pulse bg-brand align-middle" />
        )}
      </div>

      {selectedText && (
        <div className="flex flex-wrap items-center gap-2 rounded-md border border-line bg-panel-2 px-2.5 py-1.5 text-xs">
          <span className="max-w-[200px] truncate text-[11px] text-dim">
            &ldquo;{selectedText}&rdquo;
          </span>
          <button
            type="button"
            onClick={() => {
              onFollowUp(`Explain this more simply: "${selectedText}"`);
              setSelectedText("");
            }}
            className="text-[11px] font-medium text-brand hover:underline"
          >
            Explain simpler
          </button>
          <button
            type="button"
            onClick={() => {
              onFollowUp(`Give me a quick quiz question about: "${selectedText}"`);
              setSelectedText("");
            }}
            className="text-[11px] font-medium text-brand hover:underline"
          >
            Quiz me
          </button>
        </div>
      )}

      {(sources.length > 0 || markdown) && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2.5">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {sources.map((src) => (
              <a
                key={src.url}
                href={src.url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-[11px] text-dim transition-colors hover:text-ink"
              >
                <ExternalLink className="h-3 w-3" />
                <span>{src.title}</span>
                <span className="font-mono text-[10px]">{src.domain}</span>
              </a>
            ))}
          </div>

          <button
            type="button"
            onClick={() => {
              navigator.clipboard.writeText(markdown);
              toast.success("Lesson copied as Markdown.");
            }}
            className="inline-flex items-center gap-1.5 rounded px-1.5 py-1 text-[11px] text-dim transition-colors hover:bg-panel-2 hover:text-ink"
          >
            <Copy className="h-3 w-3" />
            Copy
          </button>
        </div>
      )}

      {followUps.length > 0 && !isStreaming && (
        <div className="space-y-1">
          <p className="text-[11px] font-medium text-dim">Follow up</p>
          <div className="flex flex-col items-start gap-1">
            {followUps.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => onFollowUp(q)}
                className="inline-flex items-start gap-1.5 text-left text-[13px] text-ink underline decoration-line-strong underline-offset-4 transition-colors hover:text-brand hover:decoration-brand"
              >
                <ArrowUpRight className="mt-1 h-3 w-3 shrink-0 text-dim" />
                <span>{q}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
