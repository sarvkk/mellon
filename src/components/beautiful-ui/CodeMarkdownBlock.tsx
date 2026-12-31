"use client";

import * as React from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeHighlight from "rehype-highlight";

const CODE_REMARK_PLUGINS = [remarkGfm];
// rehype-highlight v7 defaults to lowlight's curated `common` grammar subset (37 languages)
// and safely ignores unknown languages without throwing. Disable auto-detection (`detect: false`)
// so unlabeled blocks never brute-force language grammars.
const CODE_REHYPE_PLUGINS: Parameters<typeof ReactMarkdown>[0]["rehypePlugins"] = [
  [rehypeHighlight, { detect: false }],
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
