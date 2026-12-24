export const LOCAL_IMAGE_MIME_TYPES: Readonly<Record<string, string>> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".avif": "image/avif",
};

const LOCAL_MEDIA_ROUTE_PREFIX = "/api/media?path=";

function stripQueryAndHash(raw: string): string {
  const q = raw.indexOf("?");
  const h = raw.indexOf("#");
  const cut = q === -1 ? h : h === -1 ? q : Math.min(q, h);
  return cut === -1 ? raw : raw.slice(0, cut);
}

/**
 * Fast O(1) check returning the lowercase extension (e.g. ".png") if the path/URL
 * ends with a supported raster image extension, or null otherwise.
 */
export function getSupportedImageExtension(pathOrUrl: string): string | null {
  const clean = stripQueryAndHash(pathOrUrl.trim());
  const dot = clean.lastIndexOf(".");
  if (dot === -1 || dot < clean.length - 6) return null;
  const ext = clean.slice(dot).toLowerCase();
  return ext in LOCAL_IMAGE_MIME_TYPES ? ext : null;
}

export function getImageMimeType(filePath: string): string | null {
  const ext = getSupportedImageExtension(filePath);
  return ext ? LOCAL_IMAGE_MIME_TYPES[ext] : null;
}

function safeDecodeURIComponent(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/**
 * Extracts an absolute local filesystem path if `rawUrl` points to a local
 * raster image (`file:///...`, `/abs/path.png`, or `C:\path.png`).
 * Returns null for remote URLs, data URLs, non-image paths, or relative paths.
 */
export function extractLocalImagePath(rawUrl: string | undefined): string | null {
  if (!rawUrl) return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  // Fast bailout before any parsing: must end with a supported image extension.
  if (!getSupportedImageExtension(trimmed)) return null;

  const lower = trimmed.toLowerCase();
  if (
    lower.startsWith("http://") ||
    lower.startsWith("https://") ||
    lower.startsWith("data:") ||
    lower.startsWith("blob:") ||
    lower.startsWith("/api/")
  ) {
    return null;
  }

  if (lower.startsWith("file://")) {
    const clean = stripQueryAndHash(trimmed);
    let rest = clean.slice("file://".length);
    if (rest.toLowerCase().startsWith("localhost/")) {
      rest = rest.slice("localhost".length);
    }
    const decoded = safeDecodeURIComponent(rest);
    // Windows file:///C:/... -> C:/...
    if (/^\/[a-zA-Z]:[\\/]/.test(decoded)) {
      return decoded.slice(1);
    }
    if (decoded.startsWith("/")) {
      return decoded;
    }
    return null;
  }

  const clean = stripQueryAndHash(trimmed);
  // POSIX absolute path (exclude protocol-relative //host/path)
  if (clean.startsWith("/") && !clean.startsWith("//")) {
    return safeDecodeURIComponent(clean);
  }
  // Windows absolute path (e.g. C:\foo\bar.png or C:/foo/bar.png)
  if (/^[a-zA-Z]:[\\/]/.test(clean)) {
    return safeDecodeURIComponent(clean);
  }

  return null;
}

export function toLocalMediaUrl(filePath: string): string {
  return `${LOCAL_MEDIA_ROUTE_PREFIX}${encodeURIComponent(filePath)}`;
}

export function isLocalMediaUrl(url: string | undefined): boolean {
  return typeof url === "string" && url.startsWith(LOCAL_MEDIA_ROUTE_PREFIX);
}

export function getLocalMediaBasename(urlOrPath: string): string {
  let target = urlOrPath;
  if (isLocalMediaUrl(urlOrPath)) {
    target = safeDecodeURIComponent(urlOrPath.slice(LOCAL_MEDIA_ROUTE_PREFIX.length));
  }
  const clean = stripQueryAndHash(target);
  const slash = Math.max(clean.lastIndexOf("/"), clean.lastIndexOf("\\"));
  return slash === -1 ? clean : clean.slice(slash + 1);
}
