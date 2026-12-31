"use client";

import * as React from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import rehypeHighlight from "rehype-highlight";
import "katex/dist/katex.min.css";

const MATH_CODE_REMARK_PLUGINS = [remarkGfm, remarkMath];
// rehype-highlight v7 defaults to lowlight's curated `common` grammar subset (37 languages)
// and safely ignores unknown languages without throwing. Disable auto-detection (`detect: false`)
// so unlabeled blocks never brute-force language grammars.
const MATH_CODE_REHYPE_PLUGINS: Parameters<typeof ReactMarkdown>[0]["rehypePlugins"] = [
  [rehypeKatex, { strict: false, throwOnError: false }],
  [rehypeHighlight, { detect: false }],
];

export const MathCodeMarkdownBlock = React.memo(function MathCodeMarkdownBlock({
  content,
  components,
  urlTransform,
}: {
  content: string;
  components: Parameters<typeof ReactMarkdown>[0]["components"];
  urlTransform?: Parameters<typeof ReactMarkdown>[0]["urlTransform"];
}) {
  return (
    <ReactMarkdown
      remarkPlugins={MATH_CODE_REMARK_PLUGINS}
      rehypePlugins={MATH_CODE_REHYPE_PLUGINS}
      components={components}
      urlTransform={urlTransform}
    >
      {content}
    </ReactMarkdown>
  );
});

export default MathCodeMarkdownBlock;
