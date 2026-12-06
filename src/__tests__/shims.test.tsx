import React from "react";
import { renderToString } from "react-dom/server";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import dynamic from "../shims/dynamic";
import emptyDefault, {
  cache,
  revalidatePath,
  revalidateTag,
  unstable_cache,
  unstable_noStore,
} from "../shims/empty";
import localFont, {
  GeistMono,
  GeistSans,
  Inter,
  JetBrains_Mono,
  createFontProxy,
  googleFonts,
} from "../shims/font";
import { cookies, draftMode, headers } from "../shims/headers";
import PagesProgressBar, {
  AppProgressBar,
  useRouter as useProgressRouter,
} from "../shims/nprogress";
import Script from "../shims/script";
import { NextRequest, NextResponse, userAgent } from "../shims/server";
import { ViewTransition, startViewTransition } from "../shims/view-transition";

describe("next/dynamic shim", () => {
  it("loads async default and named components with loading fallback", async () => {
    let resolveMod!: (val: { default: React.ComponentType<{ label: string }> }) => void;
    const deferred = new Promise<{ default: React.ComponentType<{ label: string }> }>(
      (resolve) => {
        resolveMod = resolve;
      }
    );

    const LazyWidget = dynamic(() => deferred, {
      loading: () => <div data-testid="loading">Loading widget...</div>,
    });

    render(<LazyWidget label="Hello Dynamic" />);
    expect(screen.getByTestId("loading").textContent).toBe("Loading widget...");

    await act(async () => {
      resolveMod({
        default: ({ label }: { label: string }) => (
          <div data-testid="loaded">{label}</div>
        ),
      });
    });

    await waitFor(() => {
      expect(screen.getByTestId("loaded").textContent).toBe("Hello Dynamic");
    });

    // Named export loader support
    const NamedWidget = dynamic(() =>
      Promise.resolve({
        Named: () => <span data-testid="named">Named OK</span>,
      }).then((m) => m.Named)
    );
    render(<NamedWidget />);
    await waitFor(() => {
      expect(screen.getByTestId("named").textContent).toBe("Named OK");
    });
  });

  it("defers rendering on SSR when ssr: false and mounts on client", async () => {
    const ClientOnly = dynamic(
      () =>
        Promise.resolve({
          default: () => <span data-testid="client-only">Mounted</span>,
        }),
      {
        ssr: false,
        loading: () => <span>SSR Fallback</span>,
      }
    );

    const ssrHtml = renderToString(<ClientOnly />);
    expect(ssrHtml).toContain("SSR Fallback");
    expect(ssrHtml).not.toContain("Mounted");

    render(<ClientOnly />);
    await waitFor(() => {
      expect(screen.getByTestId("client-only").textContent).toBe("Mounted");
    });
  });
});

describe("next/font shim & Proxy", () => {
  it("returns clean className, variable, and style for Inter, JetBrains_Mono, localFont, and arbitrary Proxy fonts", () => {
    const inter = Inter({ subsets: ["latin"], variable: "--font-body", weight: "500" });
    expect(inter.variable).toBe("--font-body");
    expect(inter.className).toBe("next-font-inter");
    expect(inter.style.fontFamily).toContain("Inter");
    expect(inter.style.fontWeight).toBe(500);

    const mono = JetBrains_Mono({ subsets: ["latin"] });
    expect(mono.variable).toBe("--font-jetbrains-mono");
    expect(mono.style.fontFamily).toContain("JetBrains Mono");
    expect(mono.style.fontFamily).toContain("ui-monospace");

    const local = localFont({ src: "./brand.woff2", variable: "--font-brand" });
    expect(local.variable).toBe("--font-brand");
    expect(local.className).toBe("next-font-font-brand");
    expect(local.style.fontFamily).toContain("sans-serif");

    expect(GeistSans.variable).toBe("--font-geist-sans");
    expect(GeistMono.style.fontFamily).toContain("ui-monospace");

    // Arbitrary unknown Google Font via Proxy
    const proxy = createFontProxy();
    const pixel = proxy.Press_Start_2P!({ variable: "--font-pixel" });
    expect(pixel.variable).toBe("--font-pixel");
    expect(pixel.style.fontFamily).toContain("Press Start 2P");

    const serif = googleFonts.Cormorant_Garamond!();
    expect(serif.variable).toBe("--font-cormorant-garamond");
    expect(serif.style.fontFamily).toContain("ui-serif");
  });
});

describe("next/script shim", () => {
  afterEach(() => {
    document.head.innerHTML = "";
    document.body.innerHTML = "";
  });

  it("injects external scripts, deduplicates by src/id, and fires onLoad and onReady", () => {
    const onLoad = vi.fn();
    const onReady1 = vi.fn();
    const onReady2 = vi.fn();

    const { rerender } = render(
      <Script
        id="analytics-sdk"
        src="https://cdn.example.com/analytics.js"
        onLoad={onLoad}
        onReady={onReady1}
      />
    );

    const injected = document.querySelectorAll(
      'script[src="https://cdn.example.com/analytics.js"]'
    );
    expect(injected).toHaveLength(1);
    const scriptEl = injected[0] as HTMLScriptElement;
    expect(scriptEl.id).toBe("analytics-sdk");

    fireEvent(scriptEl, new Event("load"));
    expect(onLoad).toHaveBeenCalledTimes(1);
    expect(onReady1).toHaveBeenCalledTimes(1);

    // Mounting a second Script with same src deduplicates and still triggers onReady
    rerender(
      <>
        <Script
          id="analytics-sdk"
          src="https://cdn.example.com/analytics.js"
          onReady={onReady1}
        />
        <Script
          src="https://cdn.example.com/analytics.js"
          onReady={onReady2}
        />
      </>
    );

    expect(
      document.querySelectorAll(
        'script[src="https://cdn.example.com/analytics.js"]'
      )
    ).toHaveLength(1);
    expect(onReady2).toHaveBeenCalledTimes(1);
  });

  it("injects inline scripts, handles lazyOnload and onError, and deduplicates by id", async () => {
    const onReady = vi.fn();
    const onError = vi.fn();
    render(
      <>
        <Script id="inline-init" strategy="beforeInteractive" onReady={onReady}>
          {"window.__INLINE_RAN__ = true;"}
        </Script>
        <Script
          id="lazy-script"
          src="https://cdn.example.com/lazy.js"
          strategy="lazyOnload"
          onError={onError}
        />
      </>
    );

    const el = document.getElementById("inline-init");
    expect(el).not.toBeNull();
    expect(el?.parentElement).toBe(document.head);
    expect(onReady).toHaveBeenCalledTimes(1);

    await waitFor(() => {
      expect(document.getElementById("lazy-script")).not.toBeNull();
    });
    const lazyEl = document.getElementById("lazy-script") as HTMLScriptElement;
    fireEvent(lazyEl, new Event("error"));
    expect(onError).toHaveBeenCalledTimes(1);
  });
});

describe("next/headers, next/server, nprogress, view-transition, and empty shims", () => {
  it("reads browser cookies and returns safe headers/draftMode stubs", async () => {
    document.cookie = "session=abc123; path=/";
    document.cookie = "theme=dark; path=/";

    const h = await headers();
    expect(h).toBeInstanceOf(Headers);

    const c = await cookies();
    expect(c.has("session")).toBe(true);
    expect(c.get("session")).toEqual({ name: "session", value: "abc123" });
    expect(c.getAll("theme")).toEqual([{ name: "theme", value: "dark" }]);
    expect(c.size).toBeGreaterThanOrEqual(2);
    expect(() => c.set("x", "1")).not.toThrow();
    expect(() => c.delete("x")).not.toThrow();

    const dm = await draftMode();
    expect(dm.isEnabled).toBe(false);
  });

  it("provides lightweight NextRequest, NextResponse, and userAgent helpers", async () => {
    const req = new NextRequest("https://example.com/posts?tag=go", {
      headers: {
        cookie: "sid=xyz; lang=en",
        "user-agent": "Mozilla/5.0 (compatible; Googlebot/2.1)",
      },
    });
    expect(req.nextUrl.pathname).toBe("/posts");
    expect(req.nextUrl.searchParams.get("tag")).toBe("go");
    expect(req.cookies.get("sid")).toEqual({ name: "sid", value: "xyz" });
    expect(req.cookies.has("lang")).toBe(true);

    const ua = userAgent({ headers: req.headers });
    expect(ua.isBot).toBe(true);

    const jsonRes = NextResponse.json({ ok: true }, { status: 201 });
    expect(jsonRes.status).toBe(201);
    expect(await jsonRes.json()).toEqual({ ok: true });

    const redirRes = NextResponse.redirect("https://example.com/login", 302);
    expect(redirRes.status).toBe(302);
    expect(redirRes.headers.get("location")).toBe("https://example.com/login");

    const rewriteRes = NextResponse.rewrite("/internal/v2");
    expect(rewriteRes.headers.get("x-middleware-rewrite")).toBe("/internal/v2");
    expect(NextResponse.next().status).toBe(200);
  });

  it("renders nprogress, ViewTransition fallback, and empty stubs cleanly", async () => {
    const { container } = render(
      <>
        <AppProgressBar color="#000" />
        <PagesProgressBar height="3px" />
        <ViewTransition name="hero">
          <div data-testid="vt-child">Inside VT</div>
        </ViewTransition>
      </>
    );

    expect(screen.getByTestId("vt-child").textContent).toBe("Inside VT");
    expect(container.querySelectorAll("div")).toHaveLength(1);
    expect(typeof useProgressRouter).toBe("function");

    const ran = vi.fn();
    await startViewTransition(ran);
    expect(ran).toHaveBeenCalledTimes(1);

    const fn = (n: number) => n * 2;
    expect(cache(fn)(4)).toBe(8);
    expect(unstable_cache(fn, ["k"])(5)).toBe(10);
    expect(() => revalidatePath("/")).not.toThrow();
    expect(() => revalidateTag("posts")).not.toThrow();
    expect(() => unstable_noStore()).not.toThrow();
    expect(emptyDefault).toEqual({});
  });
});
