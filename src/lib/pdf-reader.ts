import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

const MAX_EXTRACTED_CHARS = 350_000;
const PDF_TIMEOUT_MS = 15_000;

export interface PdfExtractionResult {
  markdown: string;
  pageCount: number;
  extractor: "pdftotext" | "python";
}

function normalizePdfPagesToMarkdown(pages: string[]): string {
  const cleanedPages = pages
    .map((page) =>
      page
        .replace(/\r\n/g, "\n")
        .replace(/[ \t]+\n/g, "\n")
        .replace(/\n{3,}/g, "\n\n")
        .trim(),
    )
    .filter((page) => page.length > 0);

  if (cleanedPages.length === 0) return "";
  const joined = cleanedPages
    .map((page, index) => `## Page ${index + 1}\n\n${page}`)
    .join("\n\n");
  return joined.length > MAX_EXTRACTED_CHARS
    ? joined.slice(0, MAX_EXTRACTED_CHARS) + "\n\n*(Truncated for reader limit)*"
    : joined;
}

async function tryPdfToText(filePath: string): Promise<PdfExtractionResult | null> {
  try {
    const { stdout } = await execFileAsync("pdftotext", ["-layout", filePath, "-"], {
      timeout: PDF_TIMEOUT_MS,
      maxBuffer: 16 * 1024 * 1024,
    });
    const pages = stdout.split("\f");
    const markdown = normalizePdfPagesToMarkdown(pages);
    if (!markdown) return null;
    return {
      markdown,
      pageCount: pages.filter((p) => p.trim().length > 0).length,
      extractor: "pdftotext",
    };
  } catch {
    return null;
  }
}

const PY_PDF_SCRIPT = `import json, sys
path = sys.argv[1]
pages = None
for mod in ("pypdf", "PyPDF2"):
    try:
        m = __import__(mod)
        reader = m.PdfReader(path)
        pages = [(p.extract_text() or "") for p in reader.pages]
        break
    except Exception:
        pass
if pages is None:
    try:
        import fitz
        doc = fitz.open(path)
        pages = [page.get_text("text") or "" for page in doc]
    except Exception:
        pass
if pages is None:
    sys.exit(2)
print(json.dumps({"pages": pages}))
`;

async function tryPythonPdf(filePath: string): Promise<PdfExtractionResult | null> {
  const bins = process.platform === "win32" ? ["python", "python3"] : ["python3", "python"];
  for (const bin of bins) {
    try {
      const { stdout } = await execFileAsync(bin, ["-c", PY_PDF_SCRIPT, filePath], {
        timeout: PDF_TIMEOUT_MS,
        maxBuffer: 16 * 1024 * 1024,
      });
      const parsed = JSON.parse(stdout) as { pages?: unknown };
      if (!Array.isArray(parsed.pages)) continue;
      const pages = parsed.pages.map((p) => (typeof p === "string" ? p : ""));
      const markdown = normalizePdfPagesToMarkdown(pages);
      if (!markdown) return null;
      return {
        markdown,
        pageCount: pages.filter((p) => p.trim().length > 0).length,
        extractor: "python",
      };
    } catch {
      // try next interpreter
    }
  }
  return null;
}

export async function extractLocalPdfToMarkdown(filePath: string): Promise<PdfExtractionResult> {
  const fromPoppler = await tryPdfToText(filePath);
  if (fromPoppler) return fromPoppler;

  const fromPython = await tryPythonPdf(filePath);
  if (fromPython) return fromPython;

  throw new Error(
    "Could not extract text from PDF. Install poppler (`pdftotext`) or Python `pypdf`/`pymupdf` locally.",
  );
}
