import type { RouteMatch, RouteParams, RoutePattern } from "./types";

type SegmentKind = "static" | "dynamic" | "catchAll" | "optionalCatchAll";

interface ParsedSegment {
  kind: SegmentKind;
  value: string;
}

export interface CompiledRoutePattern {
  id: string;
  pattern: string;
  segments: ParsedSegment[];
  ranks: number[];
  order: number;
}

export interface RouteMatcherOptions {
  /**
   * When true, evaluates patterns strictly in the order provided instead of
   * sorting by Next.js App Router specificity (static > [param] > [...all] > [[...opt]]).
   */
  preserveOrder?: boolean;
}

export interface RouteMatcher {
  patterns: readonly CompiledRoutePattern[];
  match: (pathname: string) => RouteMatch | null;
}

const RANK_STATIC = 4;
const RANK_DYNAMIC = 3;
const RANK_CATCH_ALL = 2;
const RANK_OPTIONAL_CATCH_ALL = 1;

function safeDecodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

function normalizePathname(rawPath: string): string {
  const withoutQueryOrHash = rawPath.split(/[?#]/, 1)[0] ?? "/";
  const prefixed = withoutQueryOrHash.startsWith("/")
    ? withoutQueryOrHash
    : `/${withoutQueryOrHash}`;
  const trimmed = prefixed.replace(/\/+$/, "");
  return trimmed.length > 0 ? trimmed : "/";
}

function parsePatternSegments(pattern: string): {
  segments: ParsedSegment[];
  ranks: number[];
} {
  const clean = normalizePathname(pattern);
  if (clean === "/") {
    return { segments: [], ranks: [] };
  }

  const rawSegments = clean.split("/").filter(Boolean);
  const segments: ParsedSegment[] = [];
  const ranks: number[] = [];

  for (const raw of rawSegments) {
    // Strip Next.js App Router route groups like /(marketing)/blog
    if (raw.startsWith("(") && raw.endsWith(")") && raw.length > 2) {
      continue;
    }

    if (raw.startsWith("[[...") && raw.endsWith("]]") && raw.length > 7) {
      segments.push({
        kind: "optionalCatchAll",
        value: raw.slice(5, -2),
      });
      ranks.push(RANK_OPTIONAL_CATCH_ALL);
      continue;
    }

    if (raw.startsWith("[...") && raw.endsWith("]") && raw.length > 5) {
      segments.push({
        kind: "catchAll",
        value: raw.slice(4, -1),
      });
      ranks.push(RANK_CATCH_ALL);
      continue;
    }

    if (raw.startsWith("[") && raw.endsWith("]") && raw.length > 2) {
      segments.push({
        kind: "dynamic",
        value: raw.slice(1, -1),
      });
      ranks.push(RANK_DYNAMIC);
      continue;
    }

    segments.push({
      kind: "static",
      value: raw,
    });
    ranks.push(RANK_STATIC);
  }

  for (let i = 0; i < segments.length - 1; i += 1) {
    const seg = segments[i]!;
    if (seg.kind === "catchAll" || seg.kind === "optionalCatchAll") {
      throw new Error(
        `Invalid route pattern "${pattern}": catch-all segment "${seg.value}" must be the final segment.`
      );
    }
  }

  return { segments, ranks };
}

function compileRoutePattern(
  entry: RoutePattern,
  order: number
): CompiledRoutePattern {
  const pattern = typeof entry === "string" ? entry : entry.pattern;
  const id = typeof entry === "string" ? entry : (entry.id ?? entry.pattern);
  const { segments, ranks } = parsePatternSegments(pattern);
  return { id, pattern, segments, ranks, order };
}

function compareCompiledPatterns(
  a: CompiledRoutePattern,
  b: CompiledRoutePattern
): number {
  const minLen = Math.min(a.ranks.length, b.ranks.length);
  for (let i = 0; i < minLen; i += 1) {
    const rankA = a.ranks[i] ?? 0;
    const rankB = b.ranks[i] ?? 0;
    if (rankA !== rankB) {
      return rankB - rankA;
    }
  }

  if (a.ranks.length !== b.ranks.length) {
    const longer = a.ranks.length > b.ranks.length ? a : b;
    const nextRank = longer.ranks[minLen];
    if (nextRank === RANK_OPTIONAL_CATCH_ALL) {
      // Exact route (e.g. /docs) beats optional catch-all (e.g. /docs/[[...slug]])
      return a.ranks.length - b.ranks.length;
    }
    // More specific deeper route wins
    return b.ranks.length - a.ranks.length;
  }

  return a.order - b.order;
}

function matchCompiledPattern(
  compiled: CompiledRoutePattern,
  pathSegments: readonly string[]
): RouteParams | null {
  const params: RouteParams = {};
  const patternSegments = compiled.segments;

  let pathIndex = 0;
  for (let i = 0; i < patternSegments.length; i += 1) {
    const seg = patternSegments[i]!;

    if (seg.kind === "optionalCatchAll") {
      const rest = pathSegments.slice(pathIndex).map(safeDecodeSegment);
      if (rest.length > 0) {
        params[seg.value] = rest;
      }
      return params;
    }

    if (seg.kind === "catchAll") {
      if (pathIndex >= pathSegments.length) {
        return null;
      }
      params[seg.value] = pathSegments.slice(pathIndex).map(safeDecodeSegment);
      return params;
    }

    if (pathIndex >= pathSegments.length) {
      return null;
    }

    const currentPathSeg = pathSegments[pathIndex]!;
    if (seg.kind === "static") {
      if (currentPathSeg !== seg.value) {
        return null;
      }
    } else {
      params[seg.value] = safeDecodeSegment(currentPathSeg);
    }

    pathIndex += 1;
  }

  if (pathIndex !== pathSegments.length) {
    return null;
  }

  return params;
}

/**
 * Compiles a list of Next.js App Router route patterns (supporting static
 * segments, `[param]`, `[...catchAll]`, `[[...optionalCatchAll]]`, and
 * `(routeGroups)`) into a reusable matcher.
 */
export function createRouteMatcher(
  patterns: readonly RoutePattern[],
  options?: RouteMatcherOptions
): RouteMatcher {
  const compiled = patterns.map((entry, idx) =>
    compileRoutePattern(entry, idx)
  );
  if (!options?.preserveOrder) {
    compiled.sort(compareCompiledPatterns);
  }

  return {
    patterns: compiled,
    match(pathname: string): RouteMatch | null {
      const clean = normalizePathname(pathname);
      const pathSegments = clean === "/" ? [] : clean.split("/").filter(Boolean);

      for (const route of compiled) {
        const params = matchCompiledPattern(route, pathSegments);
        if (params !== null) {
          return {
            id: route.id,
            pattern: route.pattern,
            params,
          };
        }
      }

      return null;
    },
  };
}

/**
 * Matches a pathname against a single Next.js route pattern or an array of
 * route patterns and returns the matched route ID, pattern, and extracted params.
 */
export function matchRoute(
  pathname: string,
  patterns: RoutePattern | readonly RoutePattern[],
  options?: RouteMatcherOptions
): RouteMatch | null {
  const list = Array.isArray(patterns) ? patterns : [patterns];
  return createRouteMatcher(list, options).match(pathname);
}
