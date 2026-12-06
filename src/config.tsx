import React, {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
} from "react";

import { createHistoryRouterAdapter } from "./adapters";
import { installHistoryNavigationPatch } from "./history-patch";
import type {
  ImageLoader,
  InternalHrefContext,
  NextCompatConfig,
  PartialNextCompatConfig,
  RoutePattern,
  RouterAdapter,
} from "./types";

const CONFIG_STORE_SYMBOL = Symbol.for(
  "@kitze/inertia-next-compat/config-store"
);
const CONFIG_CONTEXT_SYMBOL = Symbol.for(
  "@kitze/inertia-next-compat/config-context"
);

function createDefaultConfig(): NextCompatConfig {
  return {
    router: createHistoryRouterAdapter(),
    routes: [],
    nonSpaPrefixes: ["/api/"],
    nonSpaPatterns: [],
    isInternalHref: undefined,
    imageLoader: undefined,
    defaultImageWidth: 1080,
    paramPropKeys: [],
    clientEnvGlobal: "__APP_ENV__",
    fallbackUrl: "/",
  };
}

interface ConfigStore {
  config: NextCompatConfig;
  listeners: Set<() => void>;
}

function getConfigStore(): ConfigStore {
  const g = globalThis as Record<symbol, ConfigStore | undefined>;
  let store = g[CONFIG_STORE_SYMBOL];
  if (!store) {
    store = {
      config: createDefaultConfig(),
      listeners: new Set(),
    };
    g[CONFIG_STORE_SYMBOL] = store;
  }
  return store;
}

function getConfigContext(): React.Context<PartialNextCompatConfig | null> {
  const g = globalThis as Record<
    symbol,
    React.Context<PartialNextCompatConfig | null> | undefined
  >;
  let ctx = g[CONFIG_CONTEXT_SYMBOL];
  if (!ctx) {
    ctx = createContext<PartialNextCompatConfig | null>(null);
    ctx.displayName = "NextCompatConfigContext";
    g[CONFIG_CONTEXT_SYMBOL] = ctx;
  }
  return ctx;
}

function subscribeConfigStore(listener: () => void): () => void {
  const store = getConfigStore();
  store.listeners.add(listener);
  return () => {
    store.listeners.delete(listener);
  };
}

function mergeConfig(
  base: NextCompatConfig,
  partial?: PartialNextCompatConfig | null
): NextCompatConfig {
  if (!partial) return base;
  return {
    router: partial.router ?? base.router,
    routes: partial.routes ?? base.routes,
    nonSpaPrefixes: partial.nonSpaPrefixes ?? base.nonSpaPrefixes,
    nonSpaPatterns: partial.nonSpaPatterns ?? base.nonSpaPatterns,
    isInternalHref:
      "isInternalHref" in partial
        ? partial.isInternalHref
        : base.isInternalHref,
    imageLoader:
      "imageLoader" in partial ? partial.imageLoader : base.imageLoader,
    defaultImageWidth: partial.defaultImageWidth ?? base.defaultImageWidth,
    paramPropKeys: partial.paramPropKeys ?? base.paramPropKeys,
    clientEnvGlobal: partial.clientEnvGlobal ?? base.clientEnvGlobal,
    fallbackUrl: partial.fallbackUrl ?? base.fallbackUrl,
  };
}

/**
 * Updates the global `@kitze/inertia-next-compat` configuration. Call this once
 * at app startup (e.g. before `createInertiaApp`) or combine with `<NextCompatProvider>`.
 */
export function configureNextCompat(
  partial: PartialNextCompatConfig
): NextCompatConfig {
  const store = getConfigStore();
  store.config = mergeConfig(store.config, partial);
  for (const listener of store.listeners) {
    listener();
  }
  return store.config;
}

/**
 * Returns the active global `@kitze/inertia-next-compat` configuration.
 */
export function getNextCompatConfig(): NextCompatConfig {
  return getConfigStore().config;
}

/**
 * Resets the global `@kitze/inertia-next-compat` configuration back to defaults.
 */
export function resetNextCompatConfig(): NextCompatConfig {
  const store = getConfigStore();
  store.config = createDefaultConfig();
  for (const listener of store.listeners) {
    listener();
  }
  return store.config;
}

/**
 * Reads the resolved configuration for the current React subtree, merging any
 * `<NextCompatProvider>` overrides over the global `configureNextCompat()` values.
 */
export function useNextCompatConfig(): NextCompatConfig {
  const globalConfig = useSyncExternalStore(
    subscribeConfigStore,
    getNextCompatConfig,
    getNextCompatConfig
  );
  const contextOverride = useContext(getConfigContext());

  return useMemo(
    () => mergeConfig(globalConfig, contextOverride),
    [globalConfig, contextOverride]
  );
}

export interface NextCompatProviderProps {
  children?: ReactNode;
  /** Optional configuration object merged with individual props below. */
  config?: PartialNextCompatConfig;
  router?: RouterAdapter;
  routes?: readonly RoutePattern[];
  nonSpaPrefixes?: readonly string[];
  nonSpaPatterns?: readonly RegExp[];
  isInternalHref?: (href: string, context: InternalHrefContext) => boolean;
  imageLoader?: ImageLoader;
  defaultImageWidth?: number;
  paramPropKeys?: readonly string[];
  clientEnvGlobal?: string;
  fallbackUrl?: string;
  /**
   * Automatically installs the reactive `history.pushState` / `replaceState`
   * patch on mount so `useSearchParams()` and `usePathname()` track `nuqs` and
   * manual history updates (default: true).
   */
  installHistoryPatch?: boolean;
}

/**
 * React context provider that scopes `@kitze/inertia-next-compat` configuration
 * (router adapter, route patterns, image loader, non-SPA prefixes) to a React
 * tree and installs the reactive history navigation patch.
 */
export function NextCompatProvider({
  children,
  config,
  router,
  routes,
  nonSpaPrefixes,
  nonSpaPatterns,
  isInternalHref,
  imageLoader,
  defaultImageWidth,
  paramPropKeys,
  clientEnvGlobal,
  fallbackUrl,
  installHistoryPatch = true,
}: NextCompatProviderProps) {
  const parentOverride = useContext(getConfigContext());

  useEffect(() => {
    if (installHistoryPatch) {
      installHistoryNavigationPatch();
    }
  }, [installHistoryPatch]);

  const mergedOverride = useMemo<PartialNextCompatConfig>(() => {
    const next: PartialNextCompatConfig = {
      ...(parentOverride ?? {}),
      ...(config ?? {}),
    };
    if (router !== undefined) next.router = router;
    if (routes !== undefined) next.routes = routes;
    if (nonSpaPrefixes !== undefined) next.nonSpaPrefixes = nonSpaPrefixes;
    if (nonSpaPatterns !== undefined) next.nonSpaPatterns = nonSpaPatterns;
    if (isInternalHref !== undefined) next.isInternalHref = isInternalHref;
    if (imageLoader !== undefined) next.imageLoader = imageLoader;
    if (defaultImageWidth !== undefined)
      next.defaultImageWidth = defaultImageWidth;
    if (paramPropKeys !== undefined) next.paramPropKeys = paramPropKeys;
    if (clientEnvGlobal !== undefined) next.clientEnvGlobal = clientEnvGlobal;
    if (fallbackUrl !== undefined) next.fallbackUrl = fallbackUrl;
    return next;
  }, [
    parentOverride,
    config,
    router,
    routes,
    nonSpaPrefixes,
    nonSpaPatterns,
    isInternalHref,
    imageLoader,
    defaultImageWidth,
    paramPropKeys,
    clientEnvGlobal,
    fallbackUrl,
  ]);

  const Context = getConfigContext();
  return <Context.Provider value={mergedOverride}>{children}</Context.Provider>;
}
