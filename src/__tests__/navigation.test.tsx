import React from "react";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  NextCompatProvider,
  configureNextCompat,
  createHistoryRouterAdapter,
  createInertiaRouterAdapter,
  installHistoryNavigationPatch,
  resetNextCompatConfig,
  uninstallHistoryNavigationPatch,
  type RouterAdapter,
} from "../index";
import {
  NotFoundError,
  ReadonlyURLSearchParams,
  RedirectError,
  isNotFoundError,
  isRedirectError,
  notFound,
  permanentRedirect,
  redirect,
  useParams,
  usePathname,
  useRouter,
  useSearchParams,
  useSelectedLayoutSegment,
  useSelectedLayoutSegments,
} from "../shims/navigation";

describe("next/navigation shim", () => {
  beforeEach(() => {
    resetNextCompatConfig();
    uninstallHistoryNavigationPatch();
    window.history.replaceState(null, "", "/");
  });

  afterEach(() => {
    cleanup();
    resetNextCompatConfig();
    uninstallHistoryNavigationPatch();
    window.history.replaceState(null, "", "/");
  });

  it("tracks usePathname and useSearchParams reactively across pushState, replaceState (nuqs), and popstate", () => {
    installHistoryNavigationPatch();

    function LocationProbe() {
      const pathname = usePathname();
      const searchParams = useSearchParams();
      return (
        <div>
          <span data-testid="path">{pathname}</span>
          <span data-testid="tab">{searchParams.get("tab") ?? "none"}</span>
          <span data-testid="page">{searchParams.get("page") ?? "1"}</span>
          <span data-testid="readonly">
            {String(searchParams instanceof ReadonlyURLSearchParams)}
          </span>
        </div>
      );
    }

    render(
      <NextCompatProvider>
        <LocationProbe />
      </NextCompatProvider>
    );

    expect(screen.getByTestId("path").textContent).toBe("/");
    expect(screen.getByTestId("tab").textContent).toBe("none");
    expect(screen.getByTestId("readonly").textContent).toBe("true");

    // Simulate nuqs calling history.replaceState without a router visit
    act(() => {
      window.history.replaceState(null, "", "/blog?tab=popular&page=3");
    });

    expect(screen.getByTestId("path").textContent).toBe("/blog");
    expect(screen.getByTestId("tab").textContent).toBe("popular");
    expect(screen.getByTestId("page").textContent).toBe("3");

    // Simulate pushState navigation
    act(() => {
      window.history.pushState(null, "", "/settings?tab=billing");
    });

    expect(screen.getByTestId("path").textContent).toBe("/settings");
    expect(screen.getByTestId("tab").textContent).toBe("billing");

    // Simulate popstate
    act(() => {
      window.history.replaceState(null, "", "/profile?tab=keys");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });

    expect(screen.getByTestId("path").textContent).toBe("/profile");
    expect(screen.getByTestId("tab").textContent).toBe("keys");
  });

  it("enforces ReadonlyURLSearchParams immutability while supporting URLSearchParams reads", () => {
    const sp = new ReadonlyURLSearchParams("a=1&a=2&b=hello");
    expect(sp instanceof URLSearchParams).toBe(true);
    expect(sp instanceof ReadonlyURLSearchParams).toBe(true);
    expect(sp.get("a")).toBe("1");
    expect(sp.getAll("a")).toEqual(["1", "2"]);
    expect(sp.has("b")).toBe(true);
    expect(sp.toString()).toBe("a=1&a=2&b=hello");

    expect(() => sp.set("a", "9")).toThrow();
    expect(() => sp.append("c", "3")).toThrow();
    expect(() => sp.delete("a")).toThrow();
    expect(() => sp.sort()).toThrow();
  });

  it("extracts dynamic [slug], [...catchAll], and [[...optional]] route params in useParams()", () => {
    const routes = [
      "/blog/[slug]",
      "/docs/[...parts]",
      "/shop/[[...filters]]",
      "/u/[username]/posts/[id]",
    ];

    function ParamsProbe() {
      const params = useParams();
      const seg = useSelectedLayoutSegment();
      const segs = useSelectedLayoutSegments();
      return (
        <div>
          <pre data-testid="params">{JSON.stringify(params)}</pre>
          <span data-testid="seg">{seg ?? "null"}</span>
          <span data-testid="segs">{segs.join(",")}</span>
        </div>
      );
    }

    window.history.replaceState(null, "", "/blog/hello-world");
    render(
      <NextCompatProvider routes={routes}>
        <ParamsProbe />
      </NextCompatProvider>
    );

    expect(JSON.parse(screen.getByTestId("params").textContent!)).toEqual({
      slug: "hello-world",
    });
    expect(screen.getByTestId("seg").textContent).toBe("hello-world");
    expect(screen.getByTestId("segs").textContent).toBe("hello-world");

    // Catch-all [...parts]
    act(() => {
      window.history.pushState(null, "", "/docs/getting-started/vite/setup");
    });
    expect(JSON.parse(screen.getByTestId("params").textContent!)).toEqual({
      parts: ["getting-started", "vite", "setup"],
    });
    expect(screen.getByTestId("segs").textContent).toBe(
      "getting-started,vite,setup"
    );

    // Optional catch-all with 0 segments
    act(() => {
      window.history.pushState(null, "", "/shop");
    });
    expect(JSON.parse(screen.getByTestId("params").textContent!)).toEqual({});

    // Optional catch-all with multiple segments
    act(() => {
      window.history.pushState(null, "", "/shop/shoes/running");
    });
    expect(JSON.parse(screen.getByTestId("params").textContent!)).toEqual({
      filters: ["shoes", "running"],
    });

    // Multi-segment dynamic route
    act(() => {
      window.history.pushState(null, "", "/u/kitze/posts/42");
    });
    expect(JSON.parse(screen.getByTestId("params").textContent!)).toEqual({
      username: "kitze",
      id: "42",
    });
  });

  it("delegates useRouter() to custom and Inertia router adapters", () => {
    const inertiaVisit = vi.fn();
    const inertiaReload = vi.fn();
    const inertiaPrefetch = vi.fn();

    const inertiaAdapter = createInertiaRouterAdapter({
      router: {
        visit: inertiaVisit,
        reload: inertiaReload,
        prefetch: inertiaPrefetch,
      },
      usePage: () => ({
        url: "/articles/inertia-post?ref=home",
        props: {
          params: { slug: "inertia-post" },
          category: "guides",
        },
      }),
    });

    let capturedRouter: ReturnType<typeof useRouter> | null = null;
    function RouterConsumer() {
      capturedRouter = useRouter();
      const params = useParams();
      return <pre data-testid="inertia-params">{JSON.stringify(params)}</pre>;
    }

    render(
      <NextCompatProvider
        router={inertiaAdapter}
        paramPropKeys={["category"]}
      >
        <RouterConsumer />
      </NextCompatProvider>
    );

    expect(JSON.parse(screen.getByTestId("inertia-params").textContent!)).toEqual({
      slug: "inertia-post",
      category: "guides",
    });

    capturedRouter!.push("/about", { scroll: false });
    expect(inertiaVisit).toHaveBeenCalledWith("/about", {
      preserveScroll: true,
    });

    capturedRouter!.replace("/login");
    expect(inertiaVisit).toHaveBeenCalledWith("/login", {
      replace: true,
      preserveScroll: false,
    });

    capturedRouter!.refresh();
    expect(inertiaReload).toHaveBeenCalledTimes(1);

    capturedRouter!.prefetch("/pricing");
    expect(inertiaPrefetch).toHaveBeenCalledWith("/pricing");
  });

  it("works with createHistoryRouterAdapter directly", () => {
    const onRefresh = vi.fn();
    const onPrefetch = vi.fn();
    const historyAdapter = createHistoryRouterAdapter({
      onRefresh,
      onPrefetch,
      scrollToTop: false,
    });

    let routerRef: ReturnType<typeof useRouter> | null = null;
    function App() {
      routerRef = useRouter();
      const pathname = usePathname();
      return <span data-testid="p">{pathname}</span>;
    }

    render(
      <NextCompatProvider router={historyAdapter}>
        <App />
      </NextCompatProvider>
    );

    act(() => {
      routerRef!.push("/features");
    });
    expect(screen.getByTestId("p").textContent).toBe("/features");

    act(() => {
      routerRef!.replace("/changelog");
    });
    expect(screen.getByTestId("p").textContent).toBe("/changelog");

    routerRef!.refresh();
    expect(onRefresh).toHaveBeenCalledTimes(1);

    routerRef!.prefetch("/docs");
    expect(onPrefetch).toHaveBeenCalledWith("/docs", undefined);
  });

  it("supports custom adapter useRouteState URL updates and nuqs history overrides", () => {
    let currentUrl = "/items/10?sort=asc";
    const adapter: RouterAdapter = {
      push: vi.fn(),
      replace: vi.fn(),
      useRouteState: () => ({ url: currentUrl }),
    };

    function Probe() {
      const path = usePathname();
      const sp = useSearchParams();
      return (
        <span data-testid="combined">
          {path}?{sp.toString()}
        </span>
      );
    }

    const { rerender } = render(
      <NextCompatProvider router={adapter}>
        <Probe />
      </NextCompatProvider>
    );
    expect(screen.getByTestId("combined").textContent).toBe(
      "/items/10?sort=asc"
    );

    currentUrl = "/items/20?sort=desc";
    rerender(
      <NextCompatProvider router={adapter}>
        <Probe />
      </NextCompatProvider>
    );
    expect(screen.getByTestId("combined").textContent).toBe(
      "/items/20?sort=desc"
    );

    // Direct history.replaceState overrides while adapter url stays unchanged
    act(() => {
      window.history.replaceState(null, "", "/items/20?sort=desc&page=4");
    });
    expect(screen.getByTestId("combined").textContent).toBe(
      "/items/20?sort=desc&page=4"
    );
  });

  it("handles redirect, permanentRedirect, notFound, and error type guards", () => {
    const push = vi.fn();
    const replace = vi.fn();
    configureNextCompat({ router: { push, replace } });

    let caughtRedirect: unknown;
    try {
      redirect("/login");
    } catch (err) {
      caughtRedirect = err;
    }
    expect(replace).toHaveBeenCalledWith("/login", { replace: true });
    expect(caughtRedirect).toBeInstanceOf(RedirectError);
    expect(isRedirectError(caughtRedirect)).toBe(true);
    expect(isNotFoundError(caughtRedirect)).toBe(false);
    expect((caughtRedirect as RedirectError).statusCode).toBe(307);

    let caughtPermanent: unknown;
    try {
      permanentRedirect("/new-home", "push");
    } catch (err) {
      caughtPermanent = err;
    }
    expect(push).toHaveBeenCalledWith("/new-home");
    expect(isRedirectError(caughtPermanent)).toBe(true);
    expect((caughtPermanent as RedirectError).statusCode).toBe(308);

    let caughtNotFound: unknown;
    try {
      notFound();
    } catch (err) {
      caughtNotFound = err;
    }
    expect(caughtNotFound).toBeInstanceOf(NotFoundError);
    expect(isNotFoundError(caughtNotFound)).toBe(true);
    expect(isRedirectError(caughtNotFound)).toBe(false);
    expect(isNotFoundError({ digest: "NEXT_NOT_FOUND" })).toBe(true);
    expect(isRedirectError({ digest: "NEXT_REDIRECT;replace;/a;307;" })).toBe(
      true
    );
  });
});
