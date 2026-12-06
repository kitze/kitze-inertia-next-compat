import React from "react";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  NextCompatProvider,
  configureNextCompat,
  getNextCompatConfig,
  installHistoryNavigationPatch,
  isHistoryNavigationPatched,
  isInternalHref,
  resetNextCompatConfig,
  uninstallHistoryNavigationPatch,
  useNextCompatConfig,
} from "../index";
import { startViewTransition } from "../shims/view-transition";

describe("config store, provider scoping, and history patch lifecycle", () => {
  afterEach(() => {
    cleanup();
    resetNextCompatConfig();
    uninstallHistoryNavigationPatch();
  });

  it("updates global config reactively and merges nested NextCompatProvider overrides", () => {
    function ConfigProbe() {
      const cfg = useNextCompatConfig();
      return (
        <div>
          <span data-testid="env-global">{cfg.clientEnvGlobal}</span>
          <span data-testid="fallback">{cfg.fallbackUrl}</span>
          <span data-testid="prefixes">{cfg.nonSpaPrefixes.join(",")}</span>
        </div>
      );
    }

    render(
      <NextCompatProvider fallbackUrl="/parent">
        <NextCompatProvider nonSpaPrefixes={["/api/", "/oauth/"]}>
          <ConfigProbe />
        </NextCompatProvider>
      </NextCompatProvider>
    );

    expect(screen.getByTestId("env-global").textContent).toBe("__APP_ENV__");
    expect(screen.getByTestId("fallback").textContent).toBe("/parent");
    expect(screen.getByTestId("prefixes").textContent).toBe("/api/,/oauth/");

    act(() => {
      configureNextCompat({ clientEnvGlobal: "__RUNTIME_ENV__" });
    });

    expect(getNextCompatConfig().clientEnvGlobal).toBe("__RUNTIME_ENV__");
    expect(screen.getByTestId("env-global").textContent).toBe("__RUNTIME_ENV__");
    // Scoped provider overrides remain intact
    expect(screen.getByTestId("fallback").textContent).toBe("/parent");
    expect(screen.getByTestId("prefixes").textContent).toBe("/api/,/oauth/");
  });

  it("installs and cleanly uninstalls the history navigation patch idempotently", () => {
    const origPush = window.history.pushState;
    const origReplace = window.history.replaceState;

    expect(isHistoryNavigationPatched()).toBe(false);
    const uninstallA = installHistoryNavigationPatch();
    expect(isHistoryNavigationPatched()).toBe(true);
    const patchedPush = window.history.pushState;
    expect(patchedPush).not.toBe(origPush);

    // Calling again is idempotent (does not double-wrap)
    installHistoryNavigationPatch();
    expect(window.history.pushState).toBe(patchedPush);

    uninstallA();
    expect(isHistoryNavigationPatched()).toBe(false);
    expect(window.history.pushState).toBe(origPush);
    expect(window.history.replaceState).toBe(origReplace);
  });

  it("supports custom isInternalHref predicates and nonSpaPatterns", () => {
    const base = {
      nonSpaPrefixes: ["/api/"],
      nonSpaPatterns: [/^\/blog\/[^/]+\/opengraph-image$/],
    };

    expect(isInternalHref("/blog/hello", base)).toBe(true);
    expect(isInternalHref("?page=2", base)).toBe(true);
    expect(isInternalHref("/blog/hello/opengraph-image", base)).toBe(false);
    expect(isInternalHref("/api", base)).toBe(false);
    expect(isInternalHref("/api/users", base)).toBe(false);
    expect(isInternalHref("#anchor", base)).toBe(false);
    expect(isInternalHref("https://example.com", base)).toBe(false);

    const custom = {
      ...base,
      isInternalHref: (href: string) => href.startsWith("/app/"),
    };
    expect(isInternalHref("/app/settings", custom)).toBe(true);
    expect(isInternalHref("/blog/hello", custom)).toBe(false);
  });

  it("delegates startViewTransition to native document.startViewTransition when present", async () => {
    const cb = vi.fn();
    const mockStart = vi.fn((fn: () => void) => {
      fn();
      return { finished: Promise.resolve() };
    });

    (document as unknown as { startViewTransition?: unknown }).startViewTransition =
      mockStart;
    try {
      await startViewTransition(cb);
      expect(mockStart).toHaveBeenCalledTimes(1);
      expect(cb).toHaveBeenCalledTimes(1);
    } finally {
      delete (document as unknown as { startViewTransition?: unknown })
        .startViewTransition;
    }
  });
});
