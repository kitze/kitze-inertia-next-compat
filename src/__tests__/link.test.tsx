import React, { createRef } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  NextCompatProvider,
  resetNextCompatConfig,
  type RouterAdapter,
} from "../index";
import Link, { resolveHref } from "../shims/link";

function createMockRouter(overrides: Partial<RouterAdapter> = {}): RouterAdapter {
  return {
    push: vi.fn(),
    replace: vi.fn(),
    refresh: vi.fn(),
    back: vi.fn(),
    forward: vi.fn(),
    prefetch: vi.fn(),
    ...overrides,
  };
}

describe("next/link shim", () => {
  afterEach(() => {
    cleanup();
    resetNextCompatConfig();
  });

  it("navigates internal links via router.push and supports replace, scroll, preserveState", () => {
    const router = createMockRouter();

    render(
      <NextCompatProvider router={router}>
        <Link href="/pricing" scroll={false} preserveState>
          Pricing
        </Link>
        <Link href="/dashboard" replace>
          Dashboard
        </Link>
      </NextCompatProvider>
    );

    const pricing = screen.getByRole("link", { name: "Pricing" });
    fireEvent.click(pricing);
    expect(router.push).toHaveBeenCalledWith(
      "/pricing",
      expect.objectContaining({
        replace: false,
        preserveScroll: true,
        preserveState: true,
      })
    );

    const dashboard = screen.getByRole("link", { name: "Dashboard" });
    fireEvent.click(dashboard);
    expect(router.replace).toHaveBeenCalledWith(
      "/dashboard",
      expect.objectContaining({ replace: true })
    );

    // Next-only props must not leak to the DOM
    expect(pricing.hasAttribute("scroll")).toBe(false);
    expect(pricing.hasAttribute("preservestate")).toBe(false);
    expect(dashboard.hasAttribute("replace")).toBe(false);
  });

  it("formats UrlObject hrefs with query strings, arrays, null omission, and hashes", () => {
    expect(
      resolveHref({
        pathname: "/search",
        query: { q: "vite", tag: ["a", "b"], empty: null, skipped: undefined },
        hash: "results",
      })
    ).toBe("/search?q=vite&tag=a&tag=b#results");

    expect(
      resolveHref({
        pathname: "/docs",
        query: "?tab=api",
        hash: "#intro",
      })
    ).toBe("/docs?tab=api#intro");

    const router = createMockRouter();
    render(
      <NextCompatProvider router={router}>
        <Link href={{ pathname: "/posts", query: { page: 2 }, hash: "top" }}>
          Posts Page 2
        </Link>
      </NextCompatProvider>
    );

    const el = screen.getByRole("link", { name: "Posts Page 2" });
    expect(el.getAttribute("href")).toBe("/posts?page=2#top");
    fireEvent.click(el);
    expect(router.push).toHaveBeenCalledWith(
      "/posts?page=2#top",
      expect.any(Object)
    );
  });

  it("keeps external URLs, mailto, tel, #hash, target=_blank, download, and /api/ as native anchors", () => {
    const router = createMockRouter();
    render(
      <NextCompatProvider router={router} nonSpaPrefixes={["/api/", "/downloads/"]}>
        <Link href="https://example.com">External</Link>
        <Link href="//cdn.example.com/file">ProtocolRel</Link>
        <Link href="mailto:hi@example.com">Mail</Link>
        <Link href="tel:+1234567890">Phone</Link>
        <Link href="#features">Hash</Link>
        <Link href="/docs" target="_blank">
          Blank
        </Link>
        <Link href="/report.pdf" download>
          Download
        </Link>
        <Link href="/api/logout">Logout</Link>
        <Link href="/downloads/latest.dmg">Installer</Link>
      </NextCompatProvider>
    );

    for (const name of [
      "External",
      "ProtocolRel",
      "Mail",
      "Phone",
      "Hash",
      "Blank",
      "Download",
      "Logout",
      "Installer",
    ]) {
      const anchor = screen.getByRole("link", { name });
      const ev = new MouseEvent("click", { bubbles: true, cancelable: true });
      // Prevent jsdom navigation warning while still exercising the React click handler
      anchor.addEventListener("click", (e) => e.preventDefault(), { once: true });
      anchor.dispatchEvent(ev);
    }

    expect(router.push).not.toHaveBeenCalled();
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("respects onClick preventDefault(), onNavigate preventDefault(), and modifier clicks", () => {
    const router = createMockRouter();
    const onClick = vi.fn((e: React.MouseEvent) => e.preventDefault());
    const onNavigate = vi.fn((e: { preventDefault: () => void }) =>
      e.preventDefault()
    );

    render(
      <NextCompatProvider router={router}>
        <Link href="/blocked-click" onClick={onClick}>
          BlockedClick
        </Link>
        <Link href="/blocked-nav" onNavigate={onNavigate}>
          BlockedNav
        </Link>
        <Link href="/mod-click">ModClick</Link>
      </NextCompatProvider>
    );

    fireEvent.click(screen.getByRole("link", { name: "BlockedClick" }));
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(router.push).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("link", { name: "BlockedNav" }));
    expect(onNavigate).toHaveBeenCalledTimes(1);
    expect(router.push).not.toHaveBeenCalled();

    const modLink = screen.getByRole("link", { name: "ModClick" });
    let wasPreventedByReact = true;
    const stopJsdomNav = (e: Event) => {
      wasPreventedByReact = e.defaultPrevented;
      e.preventDefault();
    };
    window.addEventListener("click", stopJsdomNav, { once: true });
    fireEvent.click(modLink, { metaKey: true });
    expect(wasPreventedByReact).toBe(false);
    expect(router.push).not.toHaveBeenCalled();
  });

  it("supports prefetch on hover/focus, ref forwarding, legacyBehavior, and adapter LinkComponent", () => {
    const router = createMockRouter();
    const linkRef = createRef<HTMLAnchorElement>();

    render(
      <NextCompatProvider router={router}>
        <Link ref={linkRef} href="/prefetch-me" prefetch>
          Prefetch
        </Link>
        <Link href="/legacy-target" legacyBehavior passHref>
          <a>Legacy</a>
        </Link>
      </NextCompatProvider>
    );

    expect(linkRef.current).toBeInstanceOf(HTMLAnchorElement);
    expect(linkRef.current?.getAttribute("href")).toBe("/prefetch-me");

    fireEvent.mouseEnter(linkRef.current!);
    expect(router.prefetch).toHaveBeenCalledWith("/prefetch-me");

    const legacy = screen.getByRole("link", { name: "Legacy" });
    expect(legacy.getAttribute("href")).toBe("/legacy-target");
    fireEvent.click(legacy);
    expect(router.push).toHaveBeenCalledWith(
      "/legacy-target",
      expect.any(Object)
    );

    // Adapter LinkComponent delegation (e.g. Inertia Link)
    const CustomInertiaLink = React.forwardRef<
      HTMLAnchorElement,
      Record<string, unknown>
    >(function CustomInertiaLink(props, ref) {
      return (
        <a
          ref={ref}
          data-inertia-link="true"
          data-prefetch={String(props.prefetch ?? "")}
          href={String(props.href)}
        >
          {props.children as React.ReactNode}
        </a>
      );
    });

    const inertiaRouter = createMockRouter({
      LinkComponent: CustomInertiaLink,
    });

    render(
      <NextCompatProvider router={inertiaRouter}>
        <Link href="/inertia-page" prefetch>
          InertiaLink
        </Link>
      </NextCompatProvider>
    );

    const delegated = screen.getByRole("link", { name: "InertiaLink" });
    expect(delegated.getAttribute("data-inertia-link")).toBe("true");
    expect(delegated.getAttribute("data-prefetch")).toBe("hover");
  });
});
