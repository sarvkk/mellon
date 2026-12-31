import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

const MAX_EXTRACTED_CHARS = 350_000;
const PDF_TIMEOUT_MS = 15_000;

export interface PdfExtractionResult {
  markdown: string;
  pageCount: number;
  extractor: "bundled" | "pdftotext" | "python";
}

function normalizePdfPagesToMarkdown(pages: string[]): { markdown: string; nonEmptyPages: number } {
  const formattedPages: string[] = [];
  pages.forEach((raw, index) => {
    const cleaned = raw
      .replace(/\r\n/g, "\n")
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
    if (cleaned.length > 0) {
      formattedPages.push(`## Page ${index + 1}\n\n${cleaned}`);
    }
  });

  if (formattedPages.length === 0) return { markdown: "", nonEmptyPages: 0 };
  const joined = formattedPages.join("\n\n");
  const markdown =
    joined.length > MAX_EXTRACTED_CHARS
      ? joined.slice(0, MAX_EXTRACTED_CHARS) + "\n\n*(Truncated for reader limit)*"
      : joined;
  return { markdown, nonEmptyPages: formattedPages.length };
}

type BundledPdfOutcome =
  | { ok: true; result: PdfExtractionResult }
  | { ok: false; fatalError?: string };

async function tryBundledPdf(filePath: string): Promise<BundledPdfOutcome> {
  try {
    const bytes = await fs.readFile(filePath);
    const { extractText } = await import("unpdf");
    const extracted = await extractText(new Uint8Array(bytes), { mergePages: false });
    const rawPages = Array.isArray(extracted.text) ? extracted.text : [String(extracted.text ?? "")];
    const totalPages = typeof extracted.totalPages === "number" ? extracted.totalPages : rawPages.length;
    const { markdown } = normalizePdfPagesToMarkdown(rawPages);
    if (!markdown) {
      if (totalPages > 0) {
        return {
          ok: false,
          fatalError:
            "This PDF appears to be scanned or image-only (no selectable text was found). OCR is not supported in Reader yet.",
        };
      }
      return { ok: false };
    }
    return {
      ok: true,
      result: {
        markdown,
        pageCount: totalPages || rawPages.length,
        extractor: "bundled",
      },
    };
  } catch (err) {
    const name = err instanceof Error ? err.name : "";
    const msg = err instanceof Error ? err.message : String(err);
    if (/password/i.test(name) || /password|encrypted/i.test(msg)) {
      return {
        ok: false,
        fatalError: "This PDF is password-protected or encrypted and cannot be opened in Reader.",
      };
    }
    if (/invalidpdf|formaterror/i.test(name) || /invalid pdf|corrupt|not a pdf/i.test(msg)) {
      return {
        ok: false,
        fatalError: "This file could not be parsed as a valid PDF.",
      };
    }
    return { ok: false };
  }
}

async function tryPdfToText(filePath: string): Promise<PdfExtractionResult | null> {
  try {
    const { stdout } = await execFileAsync("pdftotext", ["-layout", filePath, "-"], {
      timeout: PDF_TIMEOUT_MS,
      maxBuffer: 16 * 1024 * 1024,
    });
    const pages = stdout.split("\f");
    const { markdown, nonEmptyPages } = normalizePdfPagesToMarkdown(pages);
    if (!markdown) return null;
    return {
      markdown,
      pageCount: nonEmptyPages,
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
      const { markdown, nonEmptyPages } = normalizePdfPagesToMarkdown(pages);
      if (!markdown) return null;
      return {
        markdown,
        pageCount: nonEmptyPages,
        extractor: "python",
      };
    } catch {
      // try next interpreter
    }
  }
  return null;
}

export async function extractLocalPdfToMarkdown(filePath: string): Promise<PdfExtractionResult> {
  const bundled = await tryBundledPdf(filePath);
  if (bundled.ok) return bundled.result;
  if (bundled.fatalError) throw new Error(bundled.fatalError);

  const fromPoppler = await tryPdfToText(filePath);
  if (fromPoppler) return fromPoppler;

  const fromPython = await tryPythonPdf(filePath);
  if (fromPython) return fromPython;

  throw new Error(
    "Could not extract text from this PDF. It may use an unsupported format or contain only scanned images.",
  );
}
