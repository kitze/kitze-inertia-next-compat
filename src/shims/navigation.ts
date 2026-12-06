import { useMemo, useRef, useSyncExternalStore } from "react";

import { getNextCompatConfig, useNextCompatConfig } from "../config";
import {
  getBrowserLocationHref,
  getHistoryRevision,
  subscribeHistoryNavigation,
} from "../history-patch";
import { isInternalHref } from "../href";
import { createRouteMatcher } from "../route-matcher";
import type {
  NavigateOptions,
  NextCompatConfig,
  PrefetchOptions,
  RouteParams,
  RouteState,
} from "../types";

export type { NavigateOptions, PrefetchOptions };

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

export const RedirectType = {
  push: "push",
  replace: "replace",
} as const;

export type RedirectTypeValue =
  (typeof RedirectType)[keyof typeof RedirectType];

function extractRouteStateUrl(state: RouteState | null): string | undefined {
  if (!state) return undefined;
  if (typeof state.url === "string" && state.url.length > 0) {
    return state.url;
  }
  if (typeof state.pathname === "string" && state.pathname.length > 0) {
    const search = state.search
      ? state.search.startsWith("?")
        ? state.search
        : `?${state.search}`
      : "";
    return `${state.pathname}${search}`;
  }
  return undefined;
}

function useLiveRouteState(config: NextCompatConfig): RouteState | null {
  const useRouteState = config.router.useRouteState;
  if (!useRouteState) {
    return null;
  }
  return useRouteState();
}

function useLiveLocationHref(
  config: NextCompatConfig,
  routeState: RouteState | null
): string {
  const browserHref = useSyncExternalStore(
    subscribeHistoryNavigation,
    getBrowserLocationHref,
    () => config.fallbackUrl
  );
  const currentRevision = getHistoryRevision();
  const adapterUrl = extractRouteStateUrl(routeState);

  const sourceTrackerRef = useRef<{
    lastAdapterUrl: string | undefined;
    lastRevision: number;
    preferBrowser: boolean;
  }>({
    lastAdapterUrl: adapterUrl,
    lastRevision: currentRevision,
    preferBrowser: false,
  });

  if (typeof window === "undefined") {
    return adapterUrl ?? config.fallbackUrl;
  }

  if (!adapterUrl) {
    return browserHref;
  }

  if (routeState?.preferBrowserLocation) {
    return browserHref;
  }

  const tracker = sourceTrackerRef.current;
  if (adapterUrl !== tracker.lastAdapterUrl) {
    tracker.lastAdapterUrl = adapterUrl;
    tracker.lastRevision = currentRevision;
    tracker.preferBrowser = false;
  } else if (currentRevision !== tracker.lastRevision) {
    tracker.lastRevision = currentRevision;
    tracker.preferBrowser = true;
  }

  return tracker.preferBrowser ? browserHref : adapterUrl;
}

export function usePathname(): string {
  const config = useNextCompatConfig();
  const routeState = useLiveRouteState(config);
  const liveHref = useLiveLocationHref(config, routeState);
  const rawUrl = liveHref || config.fallbackUrl || "/";
  const path = rawUrl.split(/[?#]/, 1)[0] || "/";
  return path.startsWith("/") ? path : `/${path}`;
}

export function useSearchParams(): ReadonlyURLSearchParams {
  const config = useNextCompatConfig();
  const routeState = useLiveRouteState(config);
  const liveHref = useLiveLocationHref(config, routeState);
  const rawUrl = liveHref || config.fallbackUrl || "/";
  const queryIndex = rawUrl.indexOf("?");
  const search =
    queryIndex >= 0
      ? (rawUrl.slice(queryIndex + 1).split("#", 1)[0] ?? "")
      : "";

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
  const routeState = useLiveRouteState(config);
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
  }, [explicitParams, pageProps, config.paramPropKeys, config.routes.length, matcher, pathname]);
}

export function useSelectedLayoutSegments(
  _parallelRouteKey?: string
): string[] {
  const pathname = usePathname();
  return useMemo(() => {
    const parts = pathname.split("/").filter(Boolean);
    return parts.slice(1);
  }, [pathname]);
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

export class RedirectError extends Error {
  public readonly digest: string;
  public readonly url: string;
  public readonly redirectType: RedirectTypeValue;
  public readonly statusCode: number;

  constructor(
    url: string,
    redirectType: RedirectTypeValue = "replace",
    statusCode = 307
  ) {
    super(`NEXT_REDIRECT:${url}`);
    this.name = "RedirectError";
    this.url = url;
    this.redirectType = redirectType;
    this.statusCode = statusCode;
    this.digest = `NEXT_REDIRECT;${redirectType};${url};${statusCode};`;
  }
}

export class NotFoundError extends Error {
  public readonly digest = "NEXT_NOT_FOUND";

  constructor() {
    super("NEXT_NOT_FOUND");
    this.name = "NotFoundError";
  }
}

export function isRedirectError(error: unknown): error is RedirectError {
  if (error instanceof RedirectError) {
    return true;
  }
  if (
    typeof error === "object" &&
    error !== null &&
    "digest" in error &&
    typeof (error as { digest?: unknown }).digest === "string"
  ) {
    return (error as { digest: string }).digest.startsWith("NEXT_REDIRECT;");
  }
  return false;
}

export function isNotFoundError(error: unknown): error is NotFoundError {
  if (error instanceof NotFoundError) {
    return true;
  }
  if (
    typeof error === "object" &&
    error !== null &&
    "digest" in error &&
    typeof (error as { digest?: unknown }).digest === "string"
  ) {
    const digest = (error as { digest: string }).digest;
    return (
      digest === "NEXT_NOT_FOUND" || digest === "NEXT_HTTP_ERROR_FALLBACK;404"
    );
  }
  return false;
}

export function redirect(
  url: string,
  type: RedirectTypeValue = "replace"
): never {
  const config = getNextCompatConfig();
  if (typeof window !== "undefined") {
    if (isInternalHref(url, config)) {
      if (type === "push") {
        config.router.push(url);
      } else {
        config.router.replace(url, { replace: true });
      }
    } else if (type === "push") {
      window.location.assign(url);
    } else {
      window.location.replace(url);
    }
  }
  throw new RedirectError(url, type, 307);
}

export function permanentRedirect(
  url: string,
  type: RedirectTypeValue = "replace"
): never {
  const config = getNextCompatConfig();
  if (typeof window !== "undefined") {
    if (isInternalHref(url, config)) {
      if (type === "push") {
        config.router.push(url);
      } else {
        config.router.replace(url, { replace: true });
      }
    } else if (type === "push") {
      window.location.assign(url);
    } else {
      window.location.replace(url);
    }
  }
  throw new RedirectError(url, type, 308);
}

export function notFound(): never {
  throw new NotFoundError();
}
