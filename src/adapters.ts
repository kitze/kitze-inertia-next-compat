import { ensureHistoryNavigationPatch } from "./history-patch";
import type {
  InertiaModuleLike,
  NavigateOptions,
  PrefetchOptions,
  RouterAdapter,
} from "./types";

export interface HistoryAdapterOptions {
  /** Optional handler called by `router.refresh()`. Defaults to `window.location.reload()`. */
  onRefresh?: () => void;
  /** Optional handler called by `router.prefetch(href)`. */
  onPrefetch?: (href: string, options?: PrefetchOptions) => void;
  /** Whether to scroll to top on `push`/`replace` when `scroll !== false` (default: true). */
  scrollToTop?: boolean;
}

/**
 * Default zero-dependency router adapter backed by the browser History API.
 * Automatically installs the reactive history navigation patch so `usePathname()`
 * and `useSearchParams()` update synchronously on every navigation.
 */
export function createHistoryRouterAdapter(
  options: HistoryAdapterOptions = {}
): RouterAdapter {
  const scrollToTop = options.scrollToTop ?? true;

  function maybeScrollToTop(navOptions?: NavigateOptions) {
    if (
      scrollToTop &&
      typeof window !== "undefined" &&
      navOptions?.scroll !== false &&
      navOptions?.preserveScroll !== true
    ) {
      if (typeof window.scrollTo === "function") {
        try {
          window.scrollTo(0, 0);
        } catch {
          // jsdom throws "Not implemented" on window.scrollTo
        }
      }
    }
  }

  return {
    push(href: string, navOptions?: NavigateOptions) {
      if (typeof window === "undefined") return;
      ensureHistoryNavigationPatch();
      window.history.pushState(null, "", href);
      maybeScrollToTop(navOptions);
    },
    replace(href: string, navOptions?: NavigateOptions) {
      if (typeof window === "undefined") return;
      ensureHistoryNavigationPatch();
      window.history.replaceState(window.history.state, "", href);
      maybeScrollToTop(navOptions);
    },
    refresh() {
      if (options.onRefresh) {
        options.onRefresh();
        return;
      }
      if (typeof window !== "undefined") {
        window.location.reload();
      }
    },
    back() {
      if (typeof window !== "undefined") {
        window.history.back();
      }
    },
    forward() {
      if (typeof window !== "undefined") {
        window.history.forward();
      }
    },
    prefetch(href: string, prefetchOptions?: PrefetchOptions) {
      options.onPrefetch?.(href, prefetchOptions);
    },
  };
}

export interface InertiaAdapterOptions {
  /**
   * When true (default) and `Link` is passed on the Inertia module, internal
   * `<Link>` elements delegate rendering to Inertia's `<Link>` component.
   */
  useInertiaLink?: boolean;
  /**
   * When true (default), browser `window.location` is preferred over `page.url`
   * on the client so libraries that mutate history directly (like `nuqs`) update
   * `usePathname()` and `useSearchParams()` immediately.
   */
  preferBrowserLocation?: boolean;
}

/**
 * Creates a `RouterAdapter` wired to `@inertiajs/react` (pass
 * `import * as inertia from "@inertiajs/react"` or `{ router, usePage, Link }`).
 *
 * Accepts the Inertia module structurally so `@kitze/inertia-next-compat` has
 * zero hard runtime import dependency on `@inertiajs/react` for non-Inertia apps.
 */
export function createInertiaRouterAdapter(
  inertia: InertiaModuleLike,
  options: InertiaAdapterOptions = {}
): RouterAdapter {
  const { router, usePage, Link } = inertia;
  const useInertiaLink = options.useInertiaLink ?? true;
  const preferBrowserLocation = options.preferBrowserLocation ?? true;

  return {
    push(href: string, navOptions?: NavigateOptions) {
      router.visit(href, {
        preserveScroll:
          navOptions?.preserveScroll ?? navOptions?.scroll === false,
        ...(navOptions?.preserveState !== undefined
          ? { preserveState: navOptions.preserveState }
          : {}),
      });
    },
    replace(href: string, navOptions?: NavigateOptions) {
      router.visit(href, {
        replace: true,
        preserveScroll:
          navOptions?.preserveScroll ?? navOptions?.scroll === false,
        ...(navOptions?.preserveState !== undefined
          ? { preserveState: navOptions.preserveState }
          : {}),
      });
    },
    refresh() {
      router.reload();
    },
    back() {
      if (typeof window !== "undefined") {
        window.history.back();
      }
    },
    forward() {
      if (typeof window !== "undefined") {
        window.history.forward();
      }
    },
    prefetch(href: string) {
      if (typeof router.prefetch === "function") {
        router.prefetch(href);
      }
    },
    useRouteState: usePage
      ? () => {
          try {
            const page = usePage();
            if (!page) return null;
            return {
              url: typeof page.url === "string" ? page.url : undefined,
              props: page.props,
              preferBrowserLocation,
            };
          } catch {
            return null;
          }
        }
      : undefined,
    LinkComponent: useInertiaLink ? Link : undefined,
  };
}
