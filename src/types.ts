import type React from "react";

export interface UrlObject {
  pathname?: string | null;
  query?:
    | Record<
        string,
        | string
        | number
        | boolean
        | readonly (string | number | boolean)[]
        | null
        | undefined
      >
    | string
    | null;
  hash?: string | null;
}

export type LinkHref = string | UrlObject;

export interface NavigateOptions {
  scroll?: boolean;
  replace?: boolean;
  preserveState?: boolean;
  preserveScroll?: boolean;
}

export interface PrefetchOptions {
  kind?: "auto" | "full" | "temporary";
}

export type RouteParamValue = string | string[];
export type RouteParams = Record<string, RouteParamValue>;

export interface RouteState {
  /** Full current URL (pathname + optional ?search + optional #hash). */
  url?: string;
  /** Current pathname if reported separately from url. */
  pathname?: string;
  /** Current query string (with or without leading "?") if reported separately. */
  search?: string;
  /** Explicit route params extracted by the host router. */
  params?: Record<string, string | string[] | undefined>;
  /** Arbitrary page props (e.g. Inertia page.props). */
  props?: Record<string, unknown>;
  /**
   * When true, browser `window.location` is preferred over `url` on the client
   * (used by Inertia so direct `history.replaceState` calls from libraries like
   * `nuqs` stay synchronously reflected in `usePathname` / `useSearchParams`).
   */
  preferBrowserLocation?: boolean;
}

export interface AdapterLinkProps
  extends Omit<React.AnchorHTMLAttributes<HTMLAnchorElement>, "href"> {
  href: string;
  replace?: boolean;
  preserveScroll?: boolean;
  preserveState?: boolean;
  prefetch?: boolean | "hover" | "mount" | "click" | readonly ("hover" | "mount" | "click")[];
  children?: React.ReactNode;
}

export interface RouterAdapter {
  /** Navigate to an internal URL by pushing a history entry. */
  push: (href: string, options?: NavigateOptions) => void;
  /** Navigate to an internal URL by replacing the current history entry. */
  replace: (href: string, options?: NavigateOptions) => void;
  /** Reload / refresh the current route's server data. */
  refresh?: () => void;
  /** Navigate back in browser history. */
  back?: () => void;
  /** Navigate forward in browser history. */
  forward?: () => void;
  /** Prefetch an internal route. */
  prefetch?: (href: string, options?: PrefetchOptions) => void;
  /** Optional React hook returning live route URL, params, and page props from the host router. */
  useRouteState?: () => RouteState | null;
  /** Optional custom Link component (e.g. Inertia's Link) used for internal links. */
  LinkComponent?: React.ComponentType<any>;
}

export type RoutePattern =
  | string
  | {
      id?: string;
      pattern: string;
    };

export interface RouteMatch {
  id: string;
  pattern: string;
  params: RouteParams;
}

export interface ImageLoaderProps {
  src: string;
  width: number;
  quality?: number;
}

export type ImageLoader = (resolverProps: ImageLoaderProps) => string;

export interface InternalHrefContext {
  target?: string;
  download?: unknown;
}

export interface NextCompatConfig {
  /** Active router adapter powering Link, navigation hooks, and redirects. */
  router: RouterAdapter;
  /** Next.js-style route patterns used to extract dynamic params in useParams(). */
  routes: readonly RoutePattern[];
  /** Path prefixes that bypass SPA navigation and use native browser requests. */
  nonSpaPrefixes: readonly string[];
  /** Path RegExp patterns that bypass SPA navigation and use native browser requests. */
  nonSpaPatterns: readonly RegExp[];
  /** Optional custom predicate overriding internal SPA link detection. */
  isInternalHref?: (href: string, context: InternalHrefContext) => boolean;
  /** Optional default image loader for next/image. */
  imageLoader?: ImageLoader;
  /** Fallback width passed to imageLoader when an image uses fill without a width. */
  defaultImageWidth: number;
  /** Optional top-level router/Inertia page prop keys read as fallback params in useParams(). */
  paramPropKeys: readonly string[];
  /** Global window property name read by readClientEnv() (default: "__APP_ENV__"). */
  clientEnvGlobal: string;
  /** Fallback URL during SSR when window is unavailable and router reports no URL. */
  fallbackUrl: string;
}

export type PartialNextCompatConfig = Partial<NextCompatConfig>;

export interface InertiaVisitOptions {
  replace?: boolean;
  preserveScroll?: boolean;
  preserveState?: boolean;
}

export interface InertiaRouterLike {
  visit: (url: string, options?: InertiaVisitOptions) => unknown;
  reload: (options?: Record<string, unknown>) => unknown;
  prefetch?: (url: string, options?: Record<string, unknown>) => unknown;
}

export interface InertiaPageLike {
  url?: string;
  props?: Record<string, unknown>;
}

export interface InertiaModuleLike {
  router: InertiaRouterLike;
  usePage?: () => InertiaPageLike;
  Link?: React.ComponentType<any>;
}
