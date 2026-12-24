import type { AcpSessionMode } from "@/lib/acp/protocol";
import type { HttpToolDefinition } from "@/lib/llm/providers/types";

const READ_ONLY_TOOLS: HttpToolDefinition[] = [
  {
    type: "function",
    function: {
      name: "read",
      description:
        "Read a text file inside the active project directory using a relative path. Supports optional 1-indexed offset and limit line numbers.",
      parameters: {
        type: "object",
        properties: {
          path: { type: "string", description: "Relative file path inside the active project." },
          offset: { type: "string", description: "Optional 1-indexed starting line number." },
          limit: { type: "string", description: "Optional maximum number of lines to return." },
        },
        required: ["path"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "ls",
      description: "List files and directories inside a relative path of the active project.",
      parameters: {
        type: "object",
        properties: {
          path: {
            type: "string",
            description: "Relative directory path (defaults to project root '.').",
          },
        },
        required: [],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "find",
      description:
        "Recursively find files in the active project matching a substring or simple glob pattern (skips node_modules, .git, .next).",
      parameters: {
        type: "object",
        properties: {
          pattern: {
            type: "string",
            description: "Filename substring or glob like '*.ts' or 'README'.",
          },
        },
        required: ["pattern"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "grep",
      description:
        "Search text across files in the active project directory using a literal string or regular expression.",
      parameters: {
        type: "object",
        properties: {
          pattern: { type: "string", description: "Literal text or regex pattern to search for." },
          glob: {
            type: "string",
            description: "Optional filename filter such as '.ts' or '.md'.",
          },
        },
        required: ["pattern"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "web_fetch",
      description:
        "Fetch a public HTTP/HTTPS web page and return its title and readable text content.",
      parameters: {
        type: "object",
        properties: {
          url: { type: "string", description: "Full http:// or https:// URL to fetch." },
        },
        required: ["url"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "web_search",
      description: "Search the web (no API key needed) and return top titles, URLs, and snippets.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "Search query." },
        },
        required: ["query"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "save_note",
      description:
        "Save a structured Markdown study note, flashcard set, or gap log into <project>/.mellon/notes/ (or ~/.mellon/notes/).",
      parameters: {
        type: "object",
        properties: {
          title: { type: "string", description: "Short note title (used for filename and heading)." },
          content: { type: "string", description: "Markdown body of the note." },
        },
        required: ["title", "content"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "list_notes",
      description: "List saved Markdown study notes in <project>/.mellon/notes/ (or ~/.mellon/notes/).",
      parameters: {
        type: "object",
        properties: {},
        required: [],
      },
    },
  },
];

const WRITE_TOOLS: HttpToolDefinition[] = [
  {
    type: "function",
    function: {
      name: "write",
      description:
        "Create a new file or overwrite an existing file inside the active project directory.",
      parameters: {
        type: "object",
        properties: {
          path: { type: "string", description: "Relative file path inside the active project." },
          content: { type: "string", description: "Full file content to write." },
        },
        required: ["path", "content"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "edit",
      description:
        "Replace an exact target snippet inside an existing file in the active project directory.",
      parameters: {
        type: "object",
        properties: {
          path: { type: "string", description: "Relative file path inside the active project." },
          old_text: { type: "string", description: "Exact existing text to replace." },
          new_text: { type: "string", description: "Replacement text." },
        },
        required: ["path", "old_text", "new_text"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "bash",
      description:
        "Run a shell command in the active project directory (30s timeout, output capped). Available outside plan mode.",
      parameters: {
        type: "object",
        properties: {
          command: { type: "string", description: "Shell command to execute." },
        },
        required: ["command"],
      },
    },
  },
];

const HTTP_TOOL_DEFINITIONS: HttpToolDefinition[] = [...READ_ONLY_TOOLS, ...WRITE_TOOLS];

/** Mirrors pi's read-only vs full toolset: `plan` mode omits write, edit, and bash. */
export function getHttpToolDefinitions(sessionMode: AcpSessionMode = "plan"): HttpToolDefinition[] {
  return sessionMode === "plan" ? READ_ONLY_TOOLS : HTTP_TOOL_DEFINITIONS;
}
