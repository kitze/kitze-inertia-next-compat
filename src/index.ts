export {
  NextCompatProvider,
  configureNextCompat,
  getNextCompatConfig,
  resetNextCompatConfig,
  useNextCompatConfig,
  type NextCompatProviderProps,
} from "./config";

export {
  createHistoryRouterAdapter,
  createInertiaRouterAdapter,
  type HistoryAdapterOptions,
  type InertiaAdapterOptions,
} from "./adapters";

export {
  installHistoryNavigationPatch,
  uninstallHistoryNavigationPatch,
  isHistoryNavigationPatched,
  subscribeHistoryNavigation,
} from "./history-patch";

export {
  matchRoute,
  createRouteMatcher,
  type CompiledRoutePattern,
  type RouteMatcher,
  type RouteMatcherOptions,
} from "./route-matcher";

export {
  readClientEnv,
  readClientEnvBool,
  readClientEnvNumber,
  readClientEnvString,
  type ClientEnvRecord,
  type ClientEnvValue,
  type ReadClientEnvOptions,
} from "./client-env";

export { resolveHref, isInternalHref } from "./href";

export type {
  AdapterLinkProps,
  ImageLoader,
  ImageLoaderProps,
  InertiaModuleLike,
  InertiaPageLike,
  InertiaRouterLike,
  InertiaVisitOptions,
  InternalHrefContext,
  LinkHref,
  NavigateOptions,
  NextCompatConfig,
  PartialNextCompatConfig,
  PrefetchOptions,
  RouteMatch,
  RouteParamValue,
  RouteParams,
  RoutePattern,
  RouteState,
  RouterAdapter,
  UrlObject,
} from "./types";
