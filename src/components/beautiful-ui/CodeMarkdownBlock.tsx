"use client";

import * as React from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeHighlight from "rehype-highlight";

const CODE_REMARK_PLUGINS = [remarkGfm];
// Disable `detect: true` so highlight.js never brute-forces 37+ language grammars on every block.
const CODE_REHYPE_PLUGINS: Parameters<typeof ReactMarkdown>[0]["rehypePlugins"] = [
  [rehypeHighlight, { detect: false, ignoreMissing: true }],
];

export const CodeMarkdownBlock = React.memo(function CodeMarkdownBlock({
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
      remarkPlugins={CODE_REMARK_PLUGINS}
      rehypePlugins={CODE_REHYPE_PLUGINS}
      components={components}
      urlTransform={urlTransform}
    >
      {content}
    </ReactMarkdown>
  );
});

export default CodeMarkdownBlock;
