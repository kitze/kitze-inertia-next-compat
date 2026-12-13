import React, {
  Component,
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
  type ReactNode,
} from "react";

import {
  getBrowserLocationHref,
  getHistoryRevision,
  subscribeHistoryNavigation,
} from "./history-patch";
import { isInternalHref } from "./href";
import type { NextCompatConfig, RouteState } from "./types";

const ROUTE_STATE_CONTEXT_SYMBOL = Symbol.for(
  "@kitze/inertia-next-compat/route-state-context"
);
const LAYOUT_DEPTH_CONTEXT_SYMBOL = Symbol.for(
  "@kitze/inertia-next-compat/layout-depth-context"
);
const ERROR_BOUNDARY_STATE_SYMBOL = Symbol.for(
  "@kitze/inertia-next-compat/error-boundary-state"
);

export const RedirectType = {
  push: "push",
  replace: "replace",
} as const;

export type RedirectTypeValue =
  (typeof RedirectType)[keyof typeof RedirectType];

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

export interface RedirectDigestError {
  readonly digest: string;
  readonly url?: string;
  readonly redirectType?: RedirectTypeValue;
  readonly statusCode?: number;
}

export interface NotFoundDigestError {
  readonly digest: string;
}

export interface ParsedRedirectError {
  url: string;
  redirectType: RedirectTypeValue;
  statusCode: number;
  digest: string;
}

export function isRedirectError(
  error: unknown
): error is RedirectError | RedirectDigestError {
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

export function parseRedirectError(
  error: unknown
): ParsedRedirectError | null {
  if (error instanceof RedirectError) {
    return {
      url: error.url,
      redirectType: error.redirectType,
      statusCode: error.statusCode,
      digest: error.digest,
    };
  }
  if (!isRedirectError(error)) {
    return null;
  }
  const digest = error.digest;
  const parts = digest.split(";");
  // Format: NEXT_REDIRECT;<type>;<url>;<statusCode>;
  const rawType = parts[1];
  const redirectType: RedirectTypeValue =
    rawType === "push" ? "push" : "replace";
  const url =
    typeof error.url === "string" && error.url.length > 0
      ? error.url
      : (parts[2] ?? "/");
  const parsedStatus =
    typeof error.statusCode === "number"
      ? error.statusCode
      : Number(parts[3]);
  const statusCode =
    Number.isFinite(parsedStatus) && parsedStatus >= 300 && parsedStatus < 400
      ? parsedStatus
      : 307;
  return { url, redirectType, statusCode, digest };
}

export function isNotFoundError(
  error: unknown
): error is NotFoundError | NotFoundDigestError {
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

interface ErrorBoundaryGlobalState {
  activeCount: number;
  renderingBoundary: boolean;
  microtaskScheduled: boolean;
}

function getErrorBoundaryGlobalState(): ErrorBoundaryGlobalState {
  const g = globalThis as Record<symbol, ErrorBoundaryGlobalState | undefined>;
  let state = g[ERROR_BOUNDARY_STATE_SYMBOL];
  if (!state) {
    state = {
      activeCount: 0,
      renderingBoundary: false,
      microtaskScheduled: false,
    };
    g[ERROR_BOUNDARY_STATE_SYMBOL] = state;
  }
  return state;
}

function markRenderingCompatErrorBoundary(): void {
  const state = getErrorBoundaryGlobalState();
  state.renderingBoundary = true;
  if (!state.microtaskScheduled) {
    state.microtaskScheduled = true;
    queueMicrotask(() => {
      state.renderingBoundary = false;
      state.microtaskScheduled = false;
    });
  }
}

export function hasActiveCompatErrorBoundary(): boolean {
  const state = getErrorBoundaryGlobalState();
  return state.activeCount > 0 || state.renderingBoundary;
}

export function executeCompatRedirect(
  config: NextCompatConfig,
  url: string,
  type: RedirectTypeValue
): void {
  if (typeof window === "undefined") {
    return;
  }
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

export interface ResolvedRouteSnapshot {
  routeState: RouteState | null;
  liveHref: string;
}

export function extractRouteStateUrl(
  state: RouteState | null
): string | undefined {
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

export function getRouteStateContext(): React.Context<ResolvedRouteSnapshot | null> {
  const g = globalThis as Record<
    symbol,
    React.Context<ResolvedRouteSnapshot | null> | undefined
  >;
  let ctx = g[ROUTE_STATE_CONTEXT_SYMBOL];
  if (!ctx) {
    ctx = createContext<ResolvedRouteSnapshot | null>(null);
    ctx.displayName = "NextCompatRouteStateContext";
    g[ROUTE_STATE_CONTEXT_SYMBOL] = ctx;
  }
  return ctx;
}

export function getLayoutDepthContext(): React.Context<number> {
  const g = globalThis as Record<symbol, React.Context<number> | undefined>;
  let ctx = g[LAYOUT_DEPTH_CONTEXT_SYMBOL];
  if (!ctx) {
    // Default depth 1 preserves backward-compatible behavior for callers not
    // wrapped in <NextCompatLayoutBoundary depth={0}>.
    ctx = createContext<number>(1);
    ctx.displayName = "NextCompatLayoutDepthContext";
    g[LAYOUT_DEPTH_CONTEXT_SYMBOL] = ctx;
  }
  return ctx;
}

export interface NextCompatLayoutBoundaryProps {
  /**
   * Number of leading path segments owned by this layout (0 = root layout,
   * 1 = first nested segment layout, etc.). If omitted, increments the parent
   * boundary's depth by 1.
   */
  depth?: number;
  children?: ReactNode;
}

export function NextCompatLayoutBoundary({
  depth,
  children,
}: NextCompatLayoutBoundaryProps) {
  const LayoutDepthContext = getLayoutDepthContext();
  const parentDepth = useContext(LayoutDepthContext);
  const resolvedDepth = depth !== undefined ? Math.max(0, depth) : parentDepth + 1;
  return (
    <LayoutDepthContext.Provider value={resolvedDepth}>
      {children}
    </LayoutDepthContext.Provider>
  );
}

const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? useLayoutEffect : useEffect;

interface SourceTrackerState {
  lastAdapterUrl: string | undefined;
  lastRevision: number;
  preferBrowser: boolean;
}

const hookKeyMap = new WeakMap<Function, number>();
let nextHookKeyId = 1;

export function getRouteStateHookKey(
  useRouteState: (() => RouteState | null) | undefined
): string {
  if (!useRouteState) {
    return "no-hook";
  }
  let id = hookKeyMap.get(useRouteState);
  if (id === undefined) {
    id = nextHookKeyId++;
    hookKeyMap.set(useRouteState, id);
  }
  return `hook-${id}`;
}

export function computeLiveHref(
  config: NextCompatConfig,
  routeState: RouteState | null,
  browserHref: string,
  currentRevision: number,
  committed: SourceTrackerState
): { liveHref: string; nextState: SourceTrackerState } {
  const adapterUrl = extractRouteStateUrl(routeState);

  if (typeof window === "undefined") {
    return {
      liveHref: adapterUrl ?? config.fallbackUrl,
      nextState: {
        lastAdapterUrl: adapterUrl,
        lastRevision: currentRevision,
        preferBrowser: false,
      },
    };
  }

  if (!adapterUrl) {
    return {
      liveHref: browserHref,
      nextState: {
        lastAdapterUrl: undefined,
        lastRevision: currentRevision,
        preferBrowser: true,
      },
    };
  }

  if (routeState?.preferBrowserLocation) {
    return {
      liveHref: browserHref,
      nextState: {
        lastAdapterUrl: adapterUrl,
        lastRevision: currentRevision,
        preferBrowser: true,
      },
    };
  }

  let nextPreferBrowser = committed.preferBrowser;
  if (adapterUrl !== committed.lastAdapterUrl) {
    nextPreferBrowser = false;
  } else if (currentRevision !== committed.lastRevision) {
    nextPreferBrowser = true;
  }

  return {
    liveHref: nextPreferBrowser ? browserHref : adapterUrl,
    nextState: {
      lastAdapterUrl: adapterUrl,
      lastRevision: currentRevision,
      preferBrowser: nextPreferBrowser,
    },
  };
}

/**
 * Keyed provider boundary that invokes `config.router.useRouteState()` once
 * for the subtree and resolves browser-vs-adapter URL precedence in one place,
 * guaranteeing that all consumers share a single consistent URL snapshot and
 * that swapping router adapters never violates React's Rules of Hooks.
 */
export function RouteStateProvider({
  config,
  children,
}: {
  config: NextCompatConfig;
  children?: ReactNode;
}) {
  const useRouteState = config.router.useRouteState;
  const routeState = useRouteState ? useRouteState() : null;
  const adapterUrl = extractRouteStateUrl(routeState);

  const browserHref = useSyncExternalStore(
    subscribeHistoryNavigation,
    getBrowserLocationHref,
    () => adapterUrl ?? config.fallbackUrl
  );
  const currentRevision = getHistoryRevision();

  const committedRef = useRef<SourceTrackerState>({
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

  const snapshot = useMemo<ResolvedRouteSnapshot>(
    () => ({ routeState, liveHref }),
    [routeState, liveHref]
  );

  const RouteStateContext = getRouteStateContext();
  return (
    <RouteStateContext.Provider value={snapshot}>
      {children}
    </RouteStateContext.Provider>
  );
}

export interface NextCompatErrorBoundaryProps {
  config: NextCompatConfig;
  resetKey?: string;
  notFoundFallback?: ReactNode;
  onNotFound?: () => void;
  onRedirect?: (redirect: ParsedRedirectError) => void;
  children?: ReactNode;
}

interface NextCompatErrorBoundaryState {
  redirect: ParsedRedirectError | null;
  notFound: boolean;
  lastResetKey?: string;
}

export class NextCompatErrorBoundary extends Component<
  NextCompatErrorBoundaryProps,
  NextCompatErrorBoundaryState
> {
  private handledRedirectDigest: string | null = null;
  private handledNotFound = false;
  private mountedBoundary = false;

  constructor(props: NextCompatErrorBoundaryProps) {
    super(props);
    this.state = {
      redirect: null,
      notFound: false,
      lastResetKey: props.resetKey,
    };
  }

  static getDerivedStateFromError(
    error: unknown
  ): Partial<NextCompatErrorBoundaryState> | null {
    const parsedRedirect = parseRedirectError(error);
    if (parsedRedirect) {
      return { redirect: parsedRedirect, notFound: false };
    }
    if (isNotFoundError(error)) {
      return { redirect: null, notFound: true };
    }
    throw error;
  }

  static getDerivedStateFromProps(
    props: NextCompatErrorBoundaryProps,
    state: NextCompatErrorBoundaryState
  ): Partial<NextCompatErrorBoundaryState> | null {
    if (props.resetKey !== state.lastResetKey) {
      return {
        redirect: null,
        notFound: false,
        lastResetKey: props.resetKey,
      };
    }
    return null;
  }

  override componentDidMount(): void {
    this.mountedBoundary = true;
    getErrorBoundaryGlobalState().activeCount += 1;
    this.flushPendingSignal();
  }

  override componentDidUpdate(prevProps: NextCompatErrorBoundaryProps): void {
    if (prevProps.resetKey !== this.props.resetKey) {
      this.handledRedirectDigest = null;
      this.handledNotFound = false;
    }
    this.flushPendingSignal();
  }

  override componentWillUnmount(): void {
    if (this.mountedBoundary) {
      this.mountedBoundary = false;
      const g = getErrorBoundaryGlobalState();
      g.activeCount = Math.max(0, g.activeCount - 1);
    }
  }

  private flushPendingSignal(): void {
    if (this.state.redirect) {
      const digest = this.state.redirect.digest;
      if (this.handledRedirectDigest !== digest) {
        this.handledRedirectDigest = digest;
        if (this.props.onRedirect) {
          this.props.onRedirect(this.state.redirect);
        } else {
          executeCompatRedirect(
            this.props.config,
            this.state.redirect.url,
            this.state.redirect.redirectType
          );
        }
      }
    } else if (this.state.notFound) {
      if (!this.handledNotFound) {
        this.handledNotFound = true;
        this.props.onNotFound?.();
      }
    }
  }

  override render(): ReactNode {
    markRenderingCompatErrorBoundary();
    if (this.state.redirect) {
      return null;
    }
    if (this.state.notFound) {
      return this.props.notFoundFallback ?? null;
    }
    return this.props.children;
  }
}
