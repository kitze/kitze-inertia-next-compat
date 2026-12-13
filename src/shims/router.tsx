import React, { useMemo, type ComponentType } from "react";

import { getNextCompatConfig } from "../config";
import { getBrowserLocationHref } from "../history-patch";
import { isInternalHref, resolveHref } from "../href";
import type { LinkHref, NavigateOptions, PrefetchOptions } from "../types";
import {
  useParams,
  usePathname,
  useRouter as useAppRouter,
  useSearchParams,
} from "./navigation";

export type PagesRouterEvent =
  | "routeChangeStart"
  | "routeChangeComplete"
  | "routeChangeError"
  | "beforeHistoryChange"
  | "hashChangeStart"
  | "hashChangeComplete";

export type PagesRouterEventHandler = (...args: unknown[]) => void;

export interface PagesRouterEvents {
  on: (event: PagesRouterEvent, handler: PagesRouterEventHandler) => void;
  off: (event: PagesRouterEvent, handler: PagesRouterEventHandler) => void;
  emit: (event: PagesRouterEvent, ...args: unknown[]) => void;
}

export interface PagesTransitionOptions extends NavigateOptions {
  shallow?: boolean;
  locale?: string | false;
}

export interface NextRouter {
  route: string;
  pathname: string;
  asPath: string;
  basePath: string;
  query: Record<string, string | string[] | undefined>;
  isReady: boolean;
  isFallback: boolean;
  isPreview: boolean;
  isLocaleDomain: boolean;
  push: (
    url: LinkHref,
    as?: LinkHref,
    options?: PagesTransitionOptions
  ) => Promise<boolean>;
  replace: (
    url: LinkHref,
    as?: LinkHref,
    options?: PagesTransitionOptions
  ) => Promise<boolean>;
  reload: () => void;
  refresh: () => void;
  back: () => void;
  forward: () => void;
  prefetch: (url: string, asPath?: string, options?: PrefetchOptions) => Promise<void>;
  beforePopState: (cb: () => boolean) => void;
  events: PagesRouterEvents;
}

const eventListeners = new Map<PagesRouterEvent, Set<PagesRouterEventHandler>>();

function createEventsBus(): PagesRouterEvents {
  return {
    on(event, handler) {
      let set = eventListeners.get(event);
      if (!set) {
        set = new Set();
        eventListeners.set(event, set);
      }
      set.add(handler);
    },
    off(event, handler) {
      eventListeners.get(event)?.delete(handler);
    },
    emit(event, ...args) {
      const set = eventListeners.get(event);
      if (!set) return;
      for (const handler of Array.from(set)) {
        handler(...args);
      }
    },
  };
}

const sharedEvents = createEventsBus();

function buildQueryMap(
  searchParams: URLSearchParams,
  params: Record<string, string | string[] | undefined>
): Record<string, string | string[] | undefined> {
  const query: Record<string, string | string[] | undefined> = {};
  for (const [key, value] of Object.entries(params)) {
    query[key] = value;
  }
  const seen = new Set<string>();
  for (const key of searchParams.keys()) {
    if (seen.has(key)) continue;
    seen.add(key);
    const values = searchParams.getAll(key);
    query[key] = values.length > 1 ? values : values[0];
  }
  return query;
}

function getCurrentLocationSnapshot(): {
  pathname: string;
  asPath: string;
  query: Record<string, string | string[] | undefined>;
} {
  const config = getNextCompatConfig();
  const raw =
    typeof window !== "undefined"
      ? getBrowserLocationHref()
      : config.fallbackUrl || "/";
  const withoutHash = raw.split("#", 1)[0] ?? "/";
  const qIdx = withoutHash.indexOf("?");
  const pathname = (qIdx >= 0 ? withoutHash.slice(0, qIdx) : withoutHash) || "/";
  const search = qIdx >= 0 ? withoutHash.slice(qIdx + 1) : "";
  const query = buildQueryMap(new URLSearchParams(search), {});
  return { pathname, asPath: raw || "/", query };
}

export function useRouter(): NextRouter {
  const appRouter = useAppRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const params = useParams();
  const searchString = searchParams.toString();
  const asPath = searchString ? `${pathname}?${searchString}` : pathname;

  const query = useMemo(
    () => buildQueryMap(searchParams, params),
    [searchParams, params]
  );

  return useMemo<NextRouter>(
    () => ({
      route: pathname,
      pathname,
      asPath,
      basePath: "",
      query,
      isReady: true,
      isFallback: false,
      isPreview: false,
      isLocaleDomain: false,
      async push(url, as, options) {
        const href = resolveHref(as ?? url);
        sharedEvents.emit("routeChangeStart", href, { shallow: Boolean(options?.shallow) });
        appRouter.push(href, options);
        sharedEvents.emit("routeChangeComplete", href, { shallow: Boolean(options?.shallow) });
        return true;
      },
      async replace(url, as, options) {
        const href = resolveHref(as ?? url);
        sharedEvents.emit("routeChangeStart", href, { shallow: Boolean(options?.shallow) });
        appRouter.replace(href, options);
        sharedEvents.emit("routeChangeComplete", href, { shallow: Boolean(options?.shallow) });
        return true;
      },
      reload() {
        appRouter.refresh();
      },
      refresh() {
        appRouter.refresh();
      },
      back() {
        appRouter.back();
      },
      forward() {
        appRouter.forward();
      },
      async prefetch(url, _asPath, options) {
        appRouter.prefetch(url, options);
      },
      beforePopState() {
        // No-op compatibility stub
      },
      events: sharedEvents,
    }),
    [appRouter, pathname, asPath, query]
  );
}

export function withRouter<P extends { router: NextRouter }>(
  WrappedComponent: ComponentType<P>
): ComponentType<Omit<P, "router">> {
  function WithRouterWrapper(props: Omit<P, "router">) {
    const router = useRouter();
    return <WrappedComponent {...(props as P)} router={router} />;
  }
  WithRouterWrapper.displayName = `withRouter(${WrappedComponent.displayName || WrappedComponent.name || "Component"})`;
  return WithRouterWrapper;
}

const Router: NextRouter = {
  get route() {
    return getCurrentLocationSnapshot().pathname;
  },
  get pathname() {
    return getCurrentLocationSnapshot().pathname;
  },
  get asPath() {
    return getCurrentLocationSnapshot().asPath;
  },
  basePath: "",
  get query() {
    return getCurrentLocationSnapshot().query;
  },
  isReady: true,
  isFallback: false,
  isPreview: false,
  isLocaleDomain: false,
  async push(url, as, options) {
    const config = getNextCompatConfig();
    const href = resolveHref(as ?? url);
    sharedEvents.emit("routeChangeStart", href, { shallow: Boolean(options?.shallow) });
    if (!isInternalHref(href, config)) {
      if (typeof window !== "undefined") {
        window.location.assign(href);
      }
      return true;
    }
    config.router.push(href, {
      ...options,
      preserveScroll: options?.preserveScroll ?? options?.scroll === false,
    });
    sharedEvents.emit("routeChangeComplete", href, { shallow: Boolean(options?.shallow) });
    return true;
  },
  async replace(url, as, options) {
    const config = getNextCompatConfig();
    const href = resolveHref(as ?? url);
    sharedEvents.emit("routeChangeStart", href, { shallow: Boolean(options?.shallow) });
    if (!isInternalHref(href, config)) {
      if (typeof window !== "undefined") {
        window.location.replace(href);
      }
      return true;
    }
    config.router.replace(href, {
      ...options,
      replace: true,
      preserveScroll: options?.preserveScroll ?? options?.scroll === false,
    });
    sharedEvents.emit("routeChangeComplete", href, { shallow: Boolean(options?.shallow) });
    return true;
  },
  reload() {
    const config = getNextCompatConfig();
    if (config.router.refresh) {
      config.router.refresh();
    } else if (typeof window !== "undefined") {
      window.location.reload();
    }
  },
  refresh() {
    this.reload();
  },
  back() {
    const config = getNextCompatConfig();
    if (config.router.back) {
      config.router.back();
    } else if (typeof window !== "undefined") {
      window.history.back();
    }
  },
  forward() {
    const config = getNextCompatConfig();
    if (config.router.forward) {
      config.router.forward();
    } else if (typeof window !== "undefined") {
      window.history.forward();
    }
  },
  async prefetch(url, _asPath, options) {
    const config = getNextCompatConfig();
    if (!isInternalHref(url, config)) return;
    config.router.prefetch?.(url, options);
  },
  beforePopState() {
    // No-op compatibility stub
  },
  events: sharedEvents,
};

export { Router };
export default Router;
