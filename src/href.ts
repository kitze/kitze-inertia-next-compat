import type {
  InternalHrefContext,
  LinkHref,
  NextCompatConfig,
} from "./types";

const EXTERNAL_PROTOCOL_RE = /^[a-zA-Z][a-zA-Z\d+\-.]*:/;

/**
 * Converts a Next.js string or `UrlObject` href into a concrete URL string.
 */
export function resolveHref(href: LinkHref): string {
  if (typeof href === "string") {
    return href;
  }

  const pathname = href.pathname ?? "";
  let search = "";

  if (typeof href.query === "string") {
    const trimmed = href.query.replace(/^\?/, "");
    if (trimmed) {
      search = `?${trimmed}`;
    }
  } else if (href.query && typeof href.query === "object") {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(href.query)) {
      if (value === undefined || value === null) continue;
      if (Array.isArray(value)) {
        for (const item of value) {
          params.append(key, String(item));
        }
      } else {
        params.set(key, String(value));
      }
    }
    const serialized = params.toString();
    if (serialized) {
      search = `?${serialized}`;
    }
  }

  const hash = href.hash
    ? href.hash.startsWith("#")
      ? href.hash
      : `#${href.hash}`
    : "";

  return `${pathname}${search}${hash}`;
}

/**
 * Determines whether a resolved href should be handled as an internal SPA
 * navigation by the configured router adapter instead of a native browser `<a>`.
 */
export function isInternalHref(
  href: string,
  config: Pick<
    NextCompatConfig,
    "nonSpaPrefixes" | "nonSpaPatterns" | "isInternalHref"
  >,
  context: InternalHrefContext = {}
): boolean {
  if (config.isInternalHref) {
    return config.isInternalHref(href, context);
  }

  if (!href) return false;
  if (
    context.download !== undefined &&
    context.download !== null &&
    context.download !== false
  ) {
    return false;
  }
  if (context.target && context.target !== "_self") return false;

  // Same-page hash anchors stay native browser jumps
  if (href.startsWith("#")) return false;

  // Protocol-relative URLs (//example.com) and schemes (https:, mailto:, tel:, etc.) are external
  if (href.startsWith("//") || EXTERNAL_PROTOCOL_RE.test(href)) return false;

  // Query-only hrefs (?tab=2) are internal
  if (href.startsWith("?")) return true;

  // Only root-relative paths are treated as internal SPA routes
  if (!href.startsWith("/")) return false;

  const pathOnly = href.split(/[?#]/, 1)[0] ?? "";

  for (const prefix of config.nonSpaPrefixes) {
    const normalizedPrefix = prefix.endsWith("/")
      ? prefix.slice(0, -1)
      : prefix;
    if (
      pathOnly === prefix ||
      pathOnly === normalizedPrefix ||
      pathOnly.startsWith(prefix)
    ) {
      return false;
    }
  }

  for (const pattern of config.nonSpaPatterns) {
    const prevLastIndex = pattern.lastIndex;
    pattern.lastIndex = 0;
    const matched = pattern.test(pathOnly);
    pattern.lastIndex = prevLastIndex;
    if (matched) {
      return false;
    }
  }

  return true;
}
