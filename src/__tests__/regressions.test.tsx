import React, { StrictMode, createRef, useEffect, useState } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  NextCompatLayoutBoundary,
  NextCompatProvider,
  RedirectError,
  acquireHistoryNavigationPatch,
  configureNextCompat,
  createHistoryRouterAdapter,
  createInertiaRouterAdapter,
  createRouteMatcher,
  isHistoryNavigationPatched,
  isInternalHref,
  isNotFoundError,
  isRedirectError,
  parseRedirectError,
  readClientEnv,
  resetNextCompatConfig,
  uninstallHistoryNavigationPatch,
  useClientEnv,
  type RouterAdapter,
} from "../index";
import dynamic from "../shims/dynamic";
import Image from "../shims/image";
import Link from "../shims/link";
import {
  notFound,
  permanentRedirect,
  redirect,
  usePathname,
  useSearchParams,
  useSelectedLayoutSegment,
  useSelectedLayoutSegments,
} from "../shims/navigation";
import PagesRouter, { useRouter as usePagesRouter, withRouter } from "../shims/router";
import Script from "../shims/script";
import { NextRequest, NextResponse } from "../shims/server";
import { startViewTransition } from "../shims/view-transition";
import { nextCompatPlugin } from "../vite";

describe("Astra 6.3 regression suite", () => {
  beforeEach(() => {
    resetNextCompatConfig();
    uninstallHistoryNavigationPatch();
    window.history.replaceState(null, "", "/");
    document.head.innerHTML = "";
    document.body.innerHTML = "";
  });

  afterEach(() => {
    cleanup();
    resetNextCompatConfig();
    uninstallHistoryNavigationPatch();
    window.history.replaceState(null, "", "/");
    document.head.innerHTML = "";
    document.body.innerHTML = "";
    delete (globalThis as Record<string, unknown>).__APP_ENV__;
    delete (globalThis as Record<string, unknown>).__SCOPED_ENV__;
    delete (globalThis as Record<string, unknown>).__GLOBAL_ENV__;
  });

  it("does not delete unrelated imports when rewriting next/font/google, preserves ViewTransition aliases, and rewrites CSS selectors accurately", () => {
    const plugin = nextCompatPlugin({
      viewTransition: true,
      rewriteNextRootSelector: true,
    });
    const transform = plugin.transform as (
      code: string,
      id: string
    ) => { code: string; map: null } | null;

    // Preceding import must stay intact
    const fontCode = [
      `import { useState } from "react";`,
      `import { Inter, /* comment */ Roboto as DisplayFont, type NextFont } from "next/font/google";`,
      `export const x = [useState, Inter, DisplayFont];`,
    ].join("\n");
    const fontOut = transform(fontCode, "/app/src/page.tsx");
    expect(fontOut?.code).toContain(`import { useState } from "react";`);
    expect(fontOut?.code).toContain(`import type { NextFont } from`);
    expect(fontOut?.code).toContain(
      `const { Inter, Roboto: DisplayFont } = __nextCompatGoogleFonts_0;`
    );

    // Aliased ViewTransition, default+named React import, and type-only import
    const vtAliased = transform(
      `import React, { useState, ViewTransition as VT, type ReactNode } from "react";`,
      "/app/src/vt.tsx"
    );
    expect(vtAliased?.code).toContain(
      `import React, { useState, type ReactNode } from 'react';`
    );
    expect(vtAliased?.code).toContain(`import { ViewTransition as VT } from`);

    const vtTypeOnly = transform(
      `import type { ViewTransition } from "react";`,
      "/app/src/vt-type.ts"
    );
    expect(vtTypeOnly).toBeNull();

    // CSS combinators, compound selectors, pseudo-classes, ID token boundaries, and mixed #app rules
    const css = [
      `#app { margin: 0; }`,
      `#__next > main { min-height: 100vh; }`,
      `#__next.dark .card:hover { color: red; }`,
      `#__next-error { display: none; }`,
    ].join("\n");
    const cssOut = transform(css, "/app/src/styles.css");
    expect(cssOut?.code).toContain(
      `#__next > main, #app > main { min-height: 100vh; }`
    );
    expect(cssOut?.code).toContain(
      `#__next.dark .card:hover, #app.dark .card:hover { color: red; }`
    );
    expect(cssOut?.code).toContain(`#__next-error { display: none; }`);
    expect(cssOut?.code).not.toContain(`#app-error`);
  });

  it("enables define when only sourceEnv or envPrefix is supplied, enforces resolveFrom path boundaries, and handles stateful RegExp stubs", async () => {
    const onlySource = nextCompatPlugin({
      sourceEnv: { NEXT_PUBLIC_ONLY_SRC: "yes", NODE_ENV: "production" },
    });
    const cfg1 = (onlySource.config as Function)({}, {});
    expect(cfg1.define?.["process.env.NEXT_PUBLIC_ONLY_SRC"]).toBe('"yes"');

    const onlyPrefix = nextCompatPlugin({
      envPrefix: "CUSTOM_PUBLIC_",
      sourceEnv: { CUSTOM_PUBLIC_FLAG: "1" },
    });
    const cfg2 = (onlyPrefix.config as Function)({}, {});
    expect(cfg2.define?.["process.env.CUSTOM_PUBLIC_FLAG"]).toBe('"1"');

    const mockResolve = vi.fn().mockResolvedValue({ id: "/ok.js" });
    const plugin = nextCompatPlugin({
      stubs: [/^@acme\/secret$/g],
      resolveFrom: {
        directories: ["/repo/apps/web"],
        importer: "/repo/frontend/src/main.tsx",
      },
    });
    const resolveId = plugin.resolveId as Function;

    // Stateful global RegExp stub matches consistently on repeated calls
    expect(String(await resolveId.call({ resolve: mockResolve }, "@acme/secret", "/a.ts", {}))).toMatch(/empty/);
    expect(String(await resolveId.call({ resolve: mockResolve }, "@acme/secret", "/a.ts", {}))).toMatch(/empty/);

    // Sibling directory /repo/apps/web-old must NOT match /repo/apps/web
    mockResolve.mockClear();
    const siblingRes = await resolveId.call(
      { resolve: mockResolve },
      "lucide-react",
      "/repo/apps/web-old/src/Icon.tsx?v=1",
      {}
    );
    expect(siblingRes).toBeNull();
    expect(mockResolve).not.toHaveBeenCalled();

    // Windows-style path inside /repo/apps/web matches
    const winRes = await resolveId.call(
      { resolve: mockResolve },
      "lucide-react",
      "\\repo\\apps\\web\\src\\Icon.tsx?import",
      {}
    );
    expect(winRes).toEqual({ id: "/ok.js" });
  });

  it("hydrates Inertia adapter SSR markup without hydration mismatch", () => {
    const inertiaAdapter = createInertiaRouterAdapter({
      router: { visit: vi.fn(), reload: vi.fn() },
      usePage: () => ({
        url: "/articles/42?tab=details",
        props: {},
      }),
    });

    function Page() {
      const pathname = usePathname();
      const searchParams = useSearchParams();
      return (
        <div>
          <span data-testid="ssr-path">{pathname}</span>
          <span data-testid="ssr-tab">{searchParams.get("tab") ?? "none"}</span>
        </div>
      );
    }

    // Server render with default browser URL still at "/"
    const serverHtml = renderToString(
      <NextCompatProvider router={inertiaAdapter}>
        <Page />
      </NextCompatProvider>
    );
    expect(serverHtml).toContain("/articles/42");
    expect(serverHtml).toContain("details");

    // Hydrate while browser location is still at "/" (preferBrowserLocation=true)
    const container = document.createElement("div");
    container.innerHTML = serverHtml;
    document.body.appendChild(container);
    const onRecoverableError = vi.fn();
    let root: ReturnType<typeof hydrateRoot>;
    act(() => {
      root = hydrateRoot(
        container,
        <NextCompatProvider router={inertiaAdapter}>
          <Page />
        </NextCompatProvider>,
        { onRecoverableError }
      );
    });
    expect(onRecoverableError).not.toHaveBeenCalled();
    act(() => {
      root!.unmount();
    });
  });

  it("switches router adapters without violating React Rules of Hooks and keeps all consumers aligned on URL", () => {
    const historyAdapter = createHistoryRouterAdapter();
    let adapterUrl = "/items/10";
    const statefulAdapter: RouterAdapter = {
      push: vi.fn(),
      replace: vi.fn(),
      useRouteState: () => {
        const [tick] = useState(0);
        return { url: `${adapterUrl}?t=${tick}` };
      },
    };

    function Probe({ id }: { id: string }) {
      const pathname = usePathname();
      const sp = useSearchParams();
      return (
        <span data-testid={id}>
          {pathname}?{sp.toString()}
        </span>
      );
    }

    const { rerender } = render(
      <NextCompatProvider router={historyAdapter}>
        <Probe id="first" />
      </NextCompatProvider>
    );
    expect(screen.getByTestId("first").textContent).toBe("/?");

    // Switch to an adapter whose useRouteState calls useState()
    rerender(
      <NextCompatProvider router={statefulAdapter}>
        <Probe id="first" />
      </NextCompatProvider>
    );
    expect(screen.getByTestId("first").textContent).toBe("/items/10?t=0");

    // Mutate history directly, then mount a second consumer — both must agree!
    act(() => {
      window.history.replaceState(null, "", "/items/20?t=0&filter=active");
    });

    rerender(
      <NextCompatProvider router={statefulAdapter}>
        <Probe id="first" />
        <Probe id="second" />
      </NextCompatProvider>
    );
    expect(screen.getByTestId("first").textContent).toBe(
      "/items/20?t=0&filter=active"
    );
    expect(screen.getByTestId("second").textContent).toBe(
      "/items/20?t=0&filter=active"
    );
  });

  it("executes render-time redirects once under StrictMode using provider-scoped router and handles notFound()", () => {
    const globalReplace = vi.fn();
    const scopedReplace = vi.fn();
    const scopedPush = vi.fn();
    configureNextCompat({ router: { push: vi.fn(), replace: globalReplace } });

    const scopedRouter: RouterAdapter = {
      push: scopedPush,
      replace: scopedReplace,
    };

    function RedirectingPage() {
      redirect("/dashboard");
      return <div>unreachable</div>;
    }

    const consoleErrorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});
    try {
      render(
        <StrictMode>
          <NextCompatProvider router={scopedRouter}>
            <RedirectingPage />
          </NextCompatProvider>
        </StrictMode>
      );

      expect(scopedReplace).toHaveBeenCalledTimes(1);
      expect(scopedReplace).toHaveBeenCalledWith("/dashboard", {
        replace: true,
      });
      expect(globalReplace).not.toHaveBeenCalled();

      // permanentRedirect push
      function PermanentPage() {
        permanentRedirect("/moved", "push");
        return null;
      }
      render(
        <StrictMode>
          <NextCompatProvider router={scopedRouter}>
            <PermanentPage />
          </NextCompatProvider>
        </StrictMode>
      );
      expect(scopedPush).toHaveBeenCalledTimes(1);
      expect(scopedPush).toHaveBeenCalledWith("/moved");

      // notFound() fallback + callback
      const onNotFound = vi.fn();
      function MissingPage() {
        notFound();
        return null;
      }
      render(
        <NextCompatProvider
          notFoundFallback={<div data-testid="nf">404 Missing</div>}
          onNotFound={onNotFound}
        >
          <MissingPage />
        </NextCompatProvider>
      );
      expect(screen.getByTestId("nf").textContent).toBe("404 Missing");
      expect(onNotFound).toHaveBeenCalledTimes(1);
    } finally {
      consoleErrorSpy.mockRestore();
    }
  });

  it("parses digest-only redirect errors safely and ignores question marks inside URL fragments", () => {
    const digestOnly = { digest: "NEXT_REDIRECT;push;/next;308;" };
    expect(isRedirectError(digestOnly)).toBe(true);
    expect(parseRedirectError(digestOnly)).toEqual({
      url: "/next",
      redirectType: "push",
      statusCode: 308,
      digest: "NEXT_REDIRECT;push;/next;308;",
    });
    const nativeErr = new RedirectError("/a", "replace", 307);
    expect(parseRedirectError(nativeErr)?.url).toBe("/a");
    expect(isNotFoundError({ digest: "NEXT_HTTP_ERROR_FALLBACK;404" })).toBe(
      true
    );

    const hashAdapter: RouterAdapter = {
      push: vi.fn(),
      replace: vi.fn(),
      useRouteState: () => ({ url: "/docs#section?tab=examples" }),
    };

    function SearchProbe() {
      const sp = useSearchParams();
      return <span data-testid="sp">{sp.toString() || "empty"}</span>;
    }

    render(
      <NextCompatProvider router={hashAdapter}>
        <SearchProbe />
      </NextCompatProvider>
    );
    expect(screen.getByTestId("sp").textContent).toBe("empty");
  });

  it("supports layout-relative useSelectedLayoutSegment(s) via NextCompatLayoutBoundary", () => {
    window.history.replaceState(null, "", "/dashboard/settings/profile");

    function Probe({ prefix }: { prefix: string }) {
      const seg = useSelectedLayoutSegment();
      const segs = useSelectedLayoutSegments();
      return (
        <div>
          <span data-testid={`${prefix}-seg`}>{seg ?? "null"}</span>
          <span data-testid={`${prefix}-segs`}>{segs.join(",")}</span>
        </div>
      );
    }

    render(
      <NextCompatProvider>
        <NextCompatLayoutBoundary depth={0}>
          <Probe prefix="root" />
          <NextCompatLayoutBoundary>
            <Probe prefix="nested" />
          </NextCompatLayoutBoundary>
        </NextCompatLayoutBoundary>
      </NextCompatProvider>
    );

    expect(screen.getByTestId("root-seg").textContent).toBe("dashboard");
    expect(screen.getByTestId("root-segs").textContent).toBe(
      "dashboard,settings,profile"
    );
    expect(screen.getByTestId("nested-seg").textContent).toBe("settings");
    expect(screen.getByTestId("nested-segs").textContent).toBe(
      "settings,profile"
    );
  });

  it("reference-counts history patch across multiple providers, preserves third-party wrappers, and keeps history.state on replace", () => {
    const origPush = window.history.pushState;
    const origReplace = window.history.replaceState;

    const release1 = acquireHistoryNavigationPatch();
    const release2 = acquireHistoryNavigationPatch();
    expect(isHistoryNavigationPatched()).toBe(true);

    release1();
    expect(isHistoryNavigationPatched()).toBe(true);
    release2();
    expect(isHistoryNavigationPatched()).toBe(false);
    expect(window.history.pushState).toBe(origPush);

    // Third-party wrapper installed after our patch must be preserved on uninstall
    const releaseOwn = acquireHistoryNavigationPatch();
    const afterPatchPush = window.history.pushState;
    const thirdPartyPush = vi.fn(function (
      this: History,
      ...args: Parameters<History["pushState"]>
    ) {
      return afterPatchPush.apply(this, args);
    });
    window.history.pushState = thirdPartyPush;

    releaseOwn();
    expect(window.history.pushState).toBe(thirdPartyPush);
    // Restore original for cleanup
    window.history.pushState = origPush;
    window.history.replaceState = origReplace;

    // Adapter replace preserves window.history.state
    window.history.replaceState({ hostMeta: "keep-me" }, "", "/start");
    const adapter = createHistoryRouterAdapter({ scrollToTop: false });
    adapter.replace("/updated?x=1");
    expect(window.location.pathname).toBe("/updated");
    expect(window.history.state).toEqual({ hostMeta: "keep-me" });
  });

  it("handles concurrent Script mounts, failed retries, conflicting non-script IDs, src changes, and worker errors", () => {
    // Non-script element with same ID must not be treated as loaded script
    const div = document.createElement("div");
    div.id = "sdk-id";
    document.body.appendChild(div);

    const onReady1 = vi.fn();
    const onReady2 = vi.fn();
    const onError = vi.fn();

    render(
      <>
        <Script id="sdk-id" src="https://cdn.example.com/concurrent.js" onReady={onReady1} />
        <Script src="https://cdn.example.com/concurrent.js" onReady={onReady2} />
      </>
    );

    const scripts = document.querySelectorAll(
      'script[src="https://cdn.example.com/concurrent.js"]'
    );
    expect(scripts).toHaveLength(1);
    // Neither ready callback fires before load completes
    expect(onReady1).not.toHaveBeenCalled();
    expect(onReady2).not.toHaveBeenCalled();

    fireEvent(scripts[0]!, new Event("load"));
    expect(onReady1).toHaveBeenCalledTimes(1);
    expect(onReady2).toHaveBeenCalledTimes(1);

    // Failed script removes itself and allows retry on remount
    const retryReady = vi.fn();
    const { unmount } = render(
      <Script src="https://cdn.example.com/flaky.js" onError={onError} />
    );
    const flaky1 = document.querySelector(
      'script[src="https://cdn.example.com/flaky.js"]'
    )!;
    fireEvent(flaky1, new Event("error"));
    expect(onError).toHaveBeenCalledTimes(1);
    expect(
      document.querySelector('script[src="https://cdn.example.com/flaky.js"]')
    ).toBeNull();
    unmount();

    render(
      <Script src="https://cdn.example.com/flaky.js" onReady={retryReady} />
    );
    const flaky2 = document.querySelector(
      'script[src="https://cdn.example.com/flaky.js"]'
    )!;
    expect(flaky2).not.toBeNull();
    expect(retryReady).not.toHaveBeenCalled();
    fireEvent(flaky2, new Event("load"));
    expect(retryReady).toHaveBeenCalledTimes(1);

    // Changing src before first script loads must not fire second script's callback
    const onReadyA = vi.fn();
    const onReadyB = vi.fn();
    const { rerender } = render(
      <Script src="https://cdn.example.com/a.js" onReady={onReadyA} />
    );
    const scriptA = document.querySelector(
      'script[src="https://cdn.example.com/a.js"]'
    )!;
    rerender(<Script src="https://cdn.example.com/b.js" onReady={onReadyB} />);
    fireEvent(scriptA, new Event("load"));
    expect(onReadyA).not.toHaveBeenCalled();
    expect(onReadyB).not.toHaveBeenCalled();

    // Worker strategy does not silently execute on main thread when Worker is absent
    const workerErr = vi.fn();
    render(
      <Script
        src="https://cdn.example.com/worker.js"
        strategy="worker"
        onError={workerErr}
      />
    );
    expect(
      document.querySelector('script[src="https://cdn.example.com/worker.js"]')
    ).toBeNull();
    expect(workerErr).toHaveBeenCalledTimes(1);
  });

  it("renders dynamic loading as JSX with effect cleanup and validates/merges loaders", async () => {
    expect(() => dynamic({} as never)).toThrow(TypeError);

    let resolveComp!: (m: { default: React.ComponentType }) => void;
    const deferred = new Promise<{ default: React.ComponentType }>((r) => {
      resolveComp = r;
    });
    const cleanupSpy = vi.fn();

    function LoadingWithEffect() {
      useEffect(() => cleanupSpy, []);
      return <div data-testid="dyn-loading">Loading</div>;
    }

    // Second options.loader overrides first loader
    const Widget = dynamic(
      () => Promise.resolve({ default: () => <div>Wrong</div> }),
      {
        loader: () => deferred,
        loading: LoadingWithEffect,
      }
    );

    render(<Widget />);
    expect(screen.getByTestId("dyn-loading")).toBeTruthy();
    expect(cleanupSpy).not.toHaveBeenCalled();

    await act(async () => {
      resolveComp({ default: () => <div data-testid="dyn-ok">Right</div> });
    });

    await waitFor(() => {
      expect(screen.getByTestId("dyn-ok").textContent).toBe("Right");
    });
    expect(cleanupSpy).toHaveBeenCalledTimes(1);
  });

  it("handles empty download='', legacyBehavior child href/target/download/refs, and stateful nonSpaPatterns", () => {
    const router: RouterAdapter = { push: vi.fn(), replace: vi.fn() };
    const globalRegex = /^\/downloads\//g;
    expect(
      isInternalHref("/downloads/a.zip", {
        nonSpaPrefixes: [],
        nonSpaPatterns: [globalRegex],
      })
    ).toBe(false);
    expect(
      isInternalHref("/downloads/a.zip", {
        nonSpaPrefixes: [],
        nonSpaPatterns: [globalRegex],
      })
    ).toBe(false);

    const parentRef = createRef<HTMLAnchorElement>();
    const childRef = createRef<HTMLAnchorElement>();

    render(
      <NextCompatProvider router={router}>
        <Link href="/report.pdf" download="">
          EmptyDownload
        </Link>
        <Link href="/parent" legacyBehavior ref={parentRef}>
          <a ref={childRef} href="/child">
            LegacyChildHref
          </a>
        </Link>
        <Link href="/internal" legacyBehavior>
          <a target="_blank">LegacyBlank</a>
        </Link>
      </NextCompatProvider>
    );

    // download="" must NOT preventDefault
    let prevented = true;
    const stopNav = (e: Event) => {
      prevented = e.defaultPrevented;
      e.preventDefault();
    };
    window.addEventListener("click", stopNav, { once: true });
    fireEvent.click(screen.getByRole("link", { name: "EmptyDownload" }));
    expect(prevented).toBe(false);
    expect(router.push).not.toHaveBeenCalled();

    // legacyBehavior navigates to effective child href and composes both refs
    const legacyAnchor = screen.getByRole("link", { name: "LegacyChildHref" });
    expect(parentRef.current).toBe(legacyAnchor);
    expect(childRef.current).toBe(legacyAnchor);
    fireEvent.click(legacyAnchor);
    expect(router.push).toHaveBeenCalledWith("/child", expect.any(Object));

    // legacyBehavior respects child target="_blank"
    (router.push as ReturnType<typeof vi.fn>).mockClear();
    window.addEventListener("click", (e) => e.preventDefault(), { once: true });
    fireEvent.click(screen.getByRole("link", { name: "LegacyBlank" }));
    expect(router.push).not.toHaveBeenCalled();
  });

  it("resets Image blur placeholder when src changes, propagates startViewTransition errors, validates route matcher & server shims, and honors clientEnvGlobal", async () => {
    // Image blur placeholder reset on src change
    const { rerender } = render(
      <Image
        src="/img-a.jpg"
        alt="Gallery"
        width={100}
        height={100}
        placeholder="blur"
        blurDataURL="data:image/png;base64,AAA"
      />
    );
    const img = screen.getByAltText("Gallery") as HTMLImageElement;
    expect(img.style.backgroundImage).toContain("AAA");
    act(() => {
      fireEvent.load(img);
    });
    expect(img.style.backgroundImage).toBe("");

    rerender(
      <Image
        src="/img-b.jpg"
        alt="Gallery"
        width={100}
        height={100}
        placeholder="blur"
        blurDataURL="data:image/png;base64,BBB"
      />
    );
    expect(img.style.backgroundImage).toContain("BBB");

    // startViewTransition propagates sync & async errors (both fallback and native)
    await expect(
      startViewTransition(() => {
        throw new Error("sync-boom");
      })
    ).rejects.toThrow("sync-boom");

    const mockStart = vi.fn((fn: () => Promise<void> | void) => {
      const p = Promise.resolve().then(() => fn());
      return { finished: p, updateCallbackDone: p };
    });
    (document as unknown as { startViewTransition?: unknown }).startViewTransition =
      mockStart;
    try {
      await expect(
        startViewTransition(async () => {
          throw new Error("native-boom");
        })
      ).rejects.toThrow("native-boom");
    } finally {
      delete (document as unknown as { startViewTransition?: unknown })
        .startViewTransition;
    }

    // Route matcher rejects non-terminal catch-all patterns
    expect(() => createRouteMatcher(["/docs/[...parts]/edit"])).toThrow();
    expect(() => createRouteMatcher(["/docs/[[...parts]]/edit"])).toThrow();

    // NextResponse.redirect status validation & NextRequest.nextUrl consistency
    expect(() => NextResponse.redirect("https://example.com/a", 200)).toThrow(
      RangeError
    );
    expect(() => NextResponse.redirect("https://example.com/a", 404)).toThrow(
      RangeError
    );
    for (const status of [301, 302, 303, 307, 308]) {
      expect(NextResponse.redirect("https://example.com/a", status).status).toBe(
        status
      );
    }
    const req = new NextRequest("https://example.com/path?q=1");
    expect(req.nextUrl.href).toBe(req.url);

    // readClientEnv & useClientEnv honor configured clientEnvGlobal
    (globalThis as Record<string, unknown>).__GLOBAL_ENV__ = {
      LIMIT: "20",
      KEY: "from-global",
    };
    (globalThis as Record<string, unknown>).__SCOPED_ENV__ = {
      KEY: "from-scoped",
    };
    configureNextCompat({ clientEnvGlobal: "__GLOBAL_ENV__" });
    const env = readClientEnv({ defaults: { LIMIT: 10, KEY: "default" } });
    expect(env.KEY).toBe("from-global");
    expect(env.LIMIT).toBe("20");

    function EnvProbe() {
      const scoped = useClientEnv({ defaults: { KEY: "default" } });
      return <span data-testid="env-key">{String(scoped.KEY)}</span>;
    }
    render(
      <NextCompatProvider clientEnvGlobal="__SCOPED_ENV__">
        <EnvProbe />
      </NextCompatProvider>
    );
    expect(screen.getByTestId("env-key").textContent).toBe("from-scoped");

    // Dedicated next/router Pages Router shim
    const push = vi.fn();
    act(() => {
      window.history.replaceState(null, "", "/posts/1?tab=comments");
    });
    function PagesProbe({ router }: { router: ReturnType<typeof usePagesRouter> }) {
      return (
        <span data-testid="pages-router">
          {router.pathname}|{router.asPath}|{String(router.query.tab)}|{String(router.isReady)}
        </span>
      );
    }
    const Wrapped = withRouter(PagesProbe);
    render(
      <NextCompatProvider router={{ push, replace: vi.fn() }}>
        <Wrapped />
      </NextCompatProvider>
    );
    expect(screen.getByTestId("pages-router").textContent).toBe(
      "/posts/1|/posts/1?tab=comments|comments|true"
    );
    expect(typeof PagesRouter.push).toBe("function");
    expect(typeof PagesRouter.events.on).toBe("function");
  });
});
