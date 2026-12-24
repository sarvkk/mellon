import dns from "node:dns/promises";
import net from "node:net";
import type { HttpToolContext, HttpToolResult } from "./types";

function htmlToReadableText(html: string): { title: string; text: string } {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = (titleMatch?.[1] ?? "").replace(/\s+/g, " ").trim();

  const cleaned = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<svg[\s\S]*?<\/svg>/gi, " ")
    .replace(/<(?:br|\/p|\/div|\/li|\/h[1-6]|\/tr)\b[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  return { title, text: cleaned.slice(0, 12_000) };
}

function isPrivateIpv4(ip: string): boolean {
  const parts = ip.split(".").map((n) => Number(n));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a >= 224) return true; // multicast / reserved
  return false;
}

function isPrivateIp(rawIp: string): boolean {
  const ip = rawIp.toLowerCase().replace(/^\[|\]$/g, "");
  const version = net.isIP(ip);
  if (version === 4) return isPrivateIpv4(ip);
  if (version === 6) {
    if (ip === "::1" || ip === "::") return true;
    if (ip.startsWith("::ffff:")) return isPrivateIpv4(ip.slice("::ffff:".length));
    if (/^(fc|fd|fe8|fe9|fea|feb|ff)/i.test(ip)) return true;
    return false;
  }
  return true;
}

function isDisallowedHostname(rawHost: string): boolean {
  const host = rawHost.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (!host) return true;
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host === "metadata.google.internal"
  ) {
    return true;
  }
  if (net.isIP(host)) return isPrivateIp(host);
  return false;
}

async function assertSafePublicUrl(parsed: URL): Promise<string | null> {
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return "Blocked URL scheme: only http:// and https:// are allowed.";
  }
  if (isDisallowedHostname(parsed.hostname)) {
    return "Blocked private, loopback, or internal address.";
  }
  if (!net.isIP(parsed.hostname.replace(/^\[|\]$/g, ""))) {
    try {
      const records = await dns.lookup(parsed.hostname, { all: true });
      if (records.length === 0 || records.some((r) => isPrivateIp(r.address))) {
        return "Blocked URL: hostname resolves to a private or loopback address.";
      }
    } catch {
      return "Unable to resolve hostname.";
    }
  }
  return null;
}

async function readResponseTextCapped(res: Response, maxBytes: number): Promise<string> {
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (total < maxBytes) {
      const { value, done } = await reader.read();
      if (done) break;
      if (!value) continue;
      const remaining = maxBytes - total;
      if (value.byteLength > remaining) {
        chunks.push(value.subarray(0, remaining));
        total += remaining;
        break;
      }
      chunks.push(value);
      total += value.byteLength;
    }
  } finally {
    try {
      await reader.cancel();
    } catch {
      // ignore
    }
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder("utf-8", { fatal: false }).decode(merged);
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&nbsp;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export async function handleWebTool(
  ctx: HttpToolContext,
): Promise<HttpToolResult | null> {
  const { name, args, signal } = ctx;

  if (name === "web_fetch") {
    const rawUrl = typeof args.url === "string" ? args.url.trim() : "";
    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      return { kind: "search", title: "Fetch web page", detail: rawUrl || "Invalid URL", output: `Invalid URL: ${rawUrl}`, isError: true };
    }
    let currentUrl = parsed;
    const initialErr = await assertSafePublicUrl(currentUrl);
    if (initialErr) {
      return { kind: "search", title: "Fetch web page", detail: rawUrl, output: initialErr, isError: true };
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    const onOuterAbort = () => controller.abort();
    signal?.addEventListener("abort", onOuterAbort, { once: true });
    try {
      let res: Response | null = null;
      for (let hop = 0; hop <= 5; hop++) {
        res = await fetch(currentUrl.toString(), {
          signal: controller.signal,
          headers: {
            "User-Agent": "Mellon-Learning-Workbench/0.1",
            Accept: "text/html,text/plain,application/json;q=0.9,*/*;q=0.5",
          },
          redirect: "manual",
        });
        if (res.status >= 300 && res.status < 400) {
          const location = res.headers.get("location");
          if (!location) break;
          if (hop === 5) {
            return { kind: "search", title: `Fetch ${currentUrl.hostname}`, detail: currentUrl.toString(), output: "Too many redirects.", isError: true };
          }
          try {
            currentUrl = new URL(location, currentUrl);
          } catch {
            return { kind: "search", title: "Fetch web page", detail: location, output: "Invalid redirect URL.", isError: true };
          }
          const hopErr = await assertSafePublicUrl(currentUrl);
          if (hopErr) {
            return { kind: "search", title: "Fetch web page", detail: currentUrl.toString(), output: hopErr, isError: true };
          }
          continue;
        }
        break;
      }
      if (!res || !res.ok) {
        return { kind: "search", title: `Fetch ${currentUrl.hostname}`, detail: currentUrl.toString(), output: res ? `HTTP ${res.status} ${res.statusText}` : "Request failed", isError: true };
      }
      const contentType = res.headers.get("content-type") || "";
      const body = await readResponseTextCapped(res, 512 * 1024);
      if (contentType.includes("text/html")) {
        const { title, text } = htmlToReadableText(body);
        const header = title ? `Title: ${title}\nURL: ${currentUrl.toString()}\n\n` : `URL: ${currentUrl.toString()}\n\n`;
        return {
          kind: "search",
          title: title ? `Fetched: ${title.slice(0, 60)}` : `Fetched ${currentUrl.hostname}`,
          detail: currentUrl.toString(),
          output: `${header}${text}`,
        };
      }
      return {
        kind: "search",
        title: `Fetched ${currentUrl.hostname}`,
        detail: currentUrl.toString(),
        output: `URL: ${currentUrl.toString()}\n\n${body.slice(0, 12_000)}`,
      };
    } catch (err) {
      return { kind: "search", title: `Fetch ${currentUrl.hostname}`, detail: currentUrl.toString(), output: err instanceof Error ? err.message : "Failed to fetch URL", isError: true };
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onOuterAbort);
    }
  }

  if (name === "web_search") {
    const query = typeof args.query === "string" ? args.query.trim() : "";
    if (!query) {
      return { kind: "search", title: "Web search", detail: "Empty query", output: "query is required.", isError: true };
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    try {
      const searchUrl = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;
      const res = await fetch(searchUrl, {
        signal: controller.signal,
        headers: { "User-Agent": "Mellon-Learning-Workbench/0.1" },
      });
      if (!res.ok) {
        return { kind: "search", title: `Search: ${query}`, detail: `HTTP ${res.status}`, output: `Search failed (${res.status}).`, isError: true };
      }
      const html = await res.text();
      const matches: string[] = [];
      const linkRe = /class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
      let m: RegExpExecArray | null;
      while ((m = linkRe.exec(html)) !== null && matches.length < 8) {
        let href = m[1];
        const uddg = href.match(/uddg=([^&]+)/);
        if (uddg) {
          try {
            href = decodeURIComponent(uddg[1]);
          } catch {
            // leave href as-is
          }
        }
        const title = decodeHtmlEntities(m[2]);
        if (title && href) matches.push(`${matches.length + 1}. ${title}\n   ${href}`);
      }
      return {
        kind: "search",
        title: `Search: ${query.slice(0, 48)}`,
        detail: `${matches.length} results`,
        output: matches.join("\n\n") || "No results found.",
      };
    } catch (err) {
      return { kind: "search", title: `Search: ${query}`, detail: query, output: err instanceof Error ? err.message : "Search failed", isError: true };
    } finally {
      clearTimeout(timer);
    }
  }


  return null;
}
