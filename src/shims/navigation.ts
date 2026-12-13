import {
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
} from "react";

import { getNextCompatConfig, useNextCompatConfig } from "../config";
import {
  getBrowserLocationHref,
  getHistoryRevision,
  subscribeHistoryNavigation,
} from "../history-patch";
import { isInternalHref } from "../href";
import {
  NextCompatErrorBoundary,
  NextCompatLayoutBoundary,
  NotFoundError,
  RedirectError,
  RedirectType,
  computeLiveHref,
  executeCompatRedirect,
  extractRouteStateUrl,
  getLayoutDepthContext,
  getRouteStateContext,
  hasActiveCompatErrorBoundary,
  isNotFoundError,
  isRedirectError,
  parseRedirectError,
  type NextCompatErrorBoundaryProps,
  type NextCompatLayoutBoundaryProps,
  type NotFoundDigestError,
  type ParsedRedirectError,
  type RedirectDigestError,
  type RedirectTypeValue,
  type ResolvedRouteSnapshot,
} from "../route-context";
import { createRouteMatcher } from "../route-matcher";
import type {
  NavigateOptions,
  NextCompatConfig,
  PrefetchOptions,
  RouteParams,
} from "../types";

export type {
  NavigateOptions,
  NextCompatErrorBoundaryProps,
  NextCompatLayoutBoundaryProps,
  NotFoundDigestError,
  ParsedRedirectError,
  PrefetchOptions,
  RedirectDigestError,
  RedirectTypeValue,
};
export {
  NextCompatErrorBoundary,
  NextCompatLayoutBoundary,
  NotFoundError,
  RedirectError,
  RedirectType,
  isNotFoundError,
  isRedirectError,
  parseRedirectError,
};

export class ReadonlyURLSearchParamsError extends Error {
  constructor() {
    super(
      "Method unavailable on `ReadonlyURLSearchParams`. Clone with `new URLSearchParams(searchParams)` before mutating."
    );
    this.name = "ReadonlyURLSearchParamsError";
  }
}

export class ReadonlyURLSearchParams extends URLSearchParams {
  override append(_name: string, _value: string): never {
    throw new ReadonlyURLSearchParamsError();
  }

  override delete(_name: string, _value?: string): never {
    throw new ReadonlyURLSearchParamsError();
  }

  override set(_name: string, _value: string): never {
    throw new ReadonlyURLSearchParamsError();
  }

  override sort(): never {
    throw new ReadonlyURLSearchParamsError();
  }
}

export interface AppRouterInstance {
  push: (href: string, options?: NavigateOptions) => void;
  replace: (href: string, options?: NavigateOptions) => void;
  refresh: () => void;
  back: () => void;
  forward: () => void;
  prefetch: (href: string, options?: PrefetchOptions) => void;
}

const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? useLayoutEffect : useEffect;

function useFallbackRouteSnapshot(
  config: NextCompatConfig
): ResolvedRouteSnapshot {
  const useRouteState = config.router.useRouteState;
  const routeState = useRouteState ? useRouteState() : null;
  const adapterUrl = extractRouteStateUrl(routeState);

  const browserHref = useSyncExternalStore(
    subscribeHistoryNavigation,
    getBrowserLocationHref,
    () => adapterUrl ?? config.fallbackUrl
  );
  const currentRevision = getHistoryRevision();

  const committedRef = useRef({
    lastAdapterUrl: adapterUrl,
    lastRevision: currentRevision,
    preferBrowser: false,
  });

  const { liveHref, nextState } = computeLiveHref(
    config,
    routeState,
    browserHref,
    currentRevision,
    committedRef.current
  );

  useIsomorphicLayoutEffect(() => {
    committedRef.current = nextState;
  });

  return { routeState, liveHref };
}

function useResolvedRouteSnapshot(
  config: NextCompatConfig
): ResolvedRouteSnapshot {
  const providerSnapshot = useContext(getRouteStateContext());
  // Keep hook order stable by avoiding conditional hook invocation when inside
  // a <NextCompatProvider>. Consumers outside a provider use the standalone fallback.
  if (providerSnapshot !== null) {
    return providerSnapshot;
  }
  // eslint-disable-next-line react-hooks/rules-of-hooks
  return useFallbackRouteSnapshot(config);
}

export function usePathname(): string {
  const config = useNextCompatConfig();
  const { liveHref } = useResolvedRouteSnapshot(config);
  const rawUrl = liveHref || config.fallbackUrl || "/";
  const path = rawUrl.split(/[?#]/, 1)[0] || "/";
  return path.startsWith("/") ? path : `/${path}`;
}

export function useSearchParams(): ReadonlyURLSearchParams {
  const config = useNextCompatConfig();
  const { liveHref } = useResolvedRouteSnapshot(config);
  const rawUrl = liveHref || config.fallbackUrl || "/";
  const withoutHash = rawUrl.split("#", 1)[0] ?? "";
  const queryIndex = withoutHash.indexOf("?");
  const search = queryIndex >= 0 ? withoutHash.slice(queryIndex + 1) : "";

  return useMemo(() => new ReadonlyURLSearchParams(search), [search]);
}

function copyValidParams(
  source: Record<string, unknown> | undefined,
  target: RouteParams
): void {
  if (!source || typeof source !== "object" || Array.isArray(source)) return;
  for (const [key, value] of Object.entries(source)) {
    if (key in target) continue;
    if (typeof value === "string") {
      target[key] = value;
    } else if (typeof value === "number") {
      target[key] = String(value);
    } else if (
      Array.isArray(value) &&
      value.every((item) => typeof item === "string")
    ) {
      target[key] = value;
    }
  }
}

export function useParams<T extends RouteParams = RouteParams>(): T {
  const config = useNextCompatConfig();
  const { routeState } = useResolvedRouteSnapshot(config);
  const pathname = usePathname();
  const matcher = useMemo(
    () => createRouteMatcher(config.routes),
    [config.routes]
  );

  const explicitParams = routeState?.params;
  const pageProps = routeState?.props;

  return useMemo(() => {
    const result: RouteParams = {};

    // 1. Direct params from the router adapter (e.g. TanStack Router)
    copyValidParams(explicitParams, result);

    // 2. Explicit `props.params` object from Inertia or page props
    if (pageProps && typeof pageProps.params === "object") {
      copyValidParams(
        pageProps.params as Record<string, unknown> | undefined,
        result
      );
    }

    // 3. Opt-in top-level prop keys configured via `paramPropKeys`
    if (pageProps && config.paramPropKeys.length > 0) {
      for (const key of config.paramPropKeys) {
        if (key in result) continue;
        const value = pageProps[key];
        if (typeof value === "string" || typeof value === "number") {
          result[key] = String(value);
        } else if (
          Array.isArray(value) &&
          value.every((item) => typeof item === "string")
        ) {
          result[key] = value;
        }
      }
    }

    // 4. Pattern matching against registered Next.js route patterns
    if (config.routes.length > 0) {
      const propRoute =
        typeof pageProps?.route === "string" && pageProps.route.startsWith("/")
          ? pageProps.route
          : undefined;
      const matched =
        matcher.match(pathname) ??
        (propRoute ? matcher.match(propRoute) : null);
      if (matched) {
        for (const [key, value] of Object.entries(matched.params)) {
          if (!(key in result)) {
            result[key] = value;
          }
        }
      }
    }

    return result as T;
  }, [
    explicitParams,
    pageProps,
    config.paramPropKeys,
    config.routes.length,
    matcher,
    pathname,
  ]);
}

export function useSelectedLayoutSegments(
  _parallelRouteKey?: string
): string[] {
  const pathname = usePathname();
  const depth = useContext(getLayoutDepthContext());
  return useMemo(() => {
    const parts = pathname.split("/").filter(Boolean);
    return parts.slice(Math.max(0, depth));
  }, [pathname, depth]);
}

export function useSelectedLayoutSegment(
  parallelRouteKey?: string
): string | null {
  const segments = useSelectedLayoutSegments(parallelRouteKey);
  return segments[0] ?? null;
}

export function useRouter(): AppRouterInstance {
  const config = useNextCompatConfig();

  return useMemo<AppRouterInstance>(
    () => ({
      push(href: string, options?: NavigateOptions) {
        if (!isInternalHref(href, config)) {
          if (typeof window !== "undefined") {
            window.location.assign(href);
          }
          return;
        }
        config.router.push(href, {
          ...options,
          preserveScroll: options?.preserveScroll ?? options?.scroll === false,
        });
      },
      replace(href: string, options?: NavigateOptions) {
        if (!isInternalHref(href, config)) {
          if (typeof window !== "undefined") {
            window.location.replace(href);
          }
          return;
        }
        config.router.replace(href, {
          ...options,
          replace: true,
          preserveScroll: options?.preserveScroll ?? options?.scroll === false,
        });
      },
      refresh() {
        if (config.router.refresh) {
          config.router.refresh();
          return;
        }
        if (typeof window !== "undefined") {
          window.location.reload();
        }
      },
      back() {
        if (config.router.back) {
          config.router.back();
          return;
        }
        if (typeof window !== "undefined") {
          window.history.back();
        }
      },
      forward() {
        if (config.router.forward) {
          config.router.forward();
          return;
        }
        if (typeof window !== "undefined") {
          window.history.forward();
        }
      },
      prefetch(href: string, options?: PrefetchOptions) {
        if (!isInternalHref(href, config)) return;
        config.router.prefetch?.(href, options);
      },
    }),
    [config]
  );
}

export function redirect(
  url: string,
  type: RedirectTypeValue = "replace"
): never {
  if (typeof window !== "undefined" && !hasActiveCompatErrorBoundary()) {
    executeCompatRedirect(getNextCompatConfig(), url, type);
  }
  throw new RedirectError(url, type, 307);
}

export function permanentRedirect(
  url: string,
  type: RedirectTypeValue = "replace"
): never {
  if (typeof window !== "undefined" && !hasActiveCompatErrorBoundary()) {
    executeCompatRedirect(getNextCompatConfig(), url, type);
  }
  throw new RedirectError(url, type, 308);
}

export function notFound(): never {
  throw new NotFoundError();
}
