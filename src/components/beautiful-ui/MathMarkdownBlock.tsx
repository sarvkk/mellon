"use client";

import * as React from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import rehypeHighlight from "rehype-highlight";
import "katex/dist/katex.min.css";

const MATH_REMARK_PLUGINS = [remarkGfm, remarkMath];
const MATH_ONLY_REHYPE: Parameters<typeof ReactMarkdown>[0]["rehypePlugins"] = [
  [rehypeKatex, { strict: false, throwOnError: false }],
];
const MATH_AND_CODE_REHYPE: Parameters<typeof ReactMarkdown>[0]["rehypePlugins"] = [
  [rehypeKatex, { strict: false, throwOnError: false }],
  [rehypeHighlight, { detect: false, ignoreMissing: true }],
];

export const MathMarkdownBlock = React.memo(function MathMarkdownBlock({
  content,
  hasCode,
  components,
  urlTransform,
}: {
  content: string;
  hasCode: boolean;
  components: Parameters<typeof ReactMarkdown>[0]["components"];
  urlTransform?: Parameters<typeof ReactMarkdown>[0]["urlTransform"];
}) {
  return (
    <ReactMarkdown
      remarkPlugins={MATH_REMARK_PLUGINS}
      rehypePlugins={hasCode ? MATH_AND_CODE_REHYPE : MATH_ONLY_REHYPE}
      components={components}
      urlTransform={urlTransform}
    >
      {content}
    </ReactMarkdown>
  );
});

export default MathMarkdownBlock;
