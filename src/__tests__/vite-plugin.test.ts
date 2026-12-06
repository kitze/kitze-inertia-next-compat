import fs from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Alias } from "vite";

import {
  createNextCompatAliases,
  defineProcessEnv,
  nextCompatPlugin,
} from "../vite";

function findAlias(aliases: Alias[], specifier: string): Alias | undefined {
  return aliases.find((entry) =>
    entry.find instanceof RegExp
      ? entry.find.test(specifier)
      : entry.find === specifier
  );
}

describe("nextCompatPlugin & Vite helpers", () => {
  afterEach(() => {
    delete (globalThis as Record<string, unknown>).__APP_ENV__;
    delete (globalThis as Record<string, unknown>).__CUSTOM_ENV__;
    document.body.innerHTML = "";
  });

  it("generates all default Next.js App Router aliases resolving to real files", () => {
    const aliases = createNextCompatAliases();
    const expectedModules = [
      "next/link",
      "next/navigation",
      "next/router",
      "next/image",
      "next/legacy/image",
      "next/dynamic",
      "next/font/google",
      "next/font/local",
      "next/headers",
      "next/script",
      "next/server",
    ];

    for (const mod of expectedModules) {
      const hit = findAlias(aliases, mod);
      expect(hit, `expected alias for ${mod}`).toBeDefined();
      expect(fs.existsSync(hit!.replacement)).toBe(true);
    }

    // Optional aliases stay off by default
    expect(findAlias(aliases, "next-nprogress-bar")).toBeUndefined();
    expect(findAlias(aliases, "nuqs/adapters/next/app")).toBeUndefined();
    expect(findAlias(aliases, "geist/font/sans")).toBeUndefined();
  });

  it("adds optional nprogressBar, nuqs, geistFonts, custom stubs, and overrides", () => {
    const aliases = createNextCompatAliases({
      nprogressBar: true,
      nuqs: true,
      geistFonts: true,
      stubs: ["server-only", "next/cache", /^@acme\/db$/],
      overrides: {
        image: "/custom/image-shim.tsx",
      },
    });

    expect(findAlias(aliases, "next-nprogress-bar")?.replacement).toMatch(
      /nprogress/
    );
    expect(findAlias(aliases, "nuqs/adapters/next/app")?.replacement).toBe(
      "nuqs/adapters/react"
    );
    expect(findAlias(aliases, "geist/font/sans")?.replacement).toMatch(/font/);
    expect(findAlias(aliases, "geist/font/mono")?.replacement).toMatch(/font/);
    expect(findAlias(aliases, "server-only")?.replacement).toMatch(/empty/);
    expect(findAlias(aliases, "next/cache")?.replacement).toMatch(/empty/);
    expect(findAlias(aliases, "@acme/db")?.replacement).toMatch(/empty/);
    expect(findAlias(aliases, "next/image")?.replacement).toBe(
      "/custom/image-shim.tsx"
    );
  });

  it("wires config() hook with resolve.alias, optimizeDeps.exclude, and define", () => {
    const plugin = nextCompatPlugin({
      nprogressBar: true,
      stubs: ["server-only", "next/cache"],
      clientEnvGlobal: "__APP_ENV__",
      env: { NEXT_PUBLIC_APP_URL: "https://example.com" },
      sourceEnv: { NODE_ENV: "production" },
    });

    const configHook = plugin.config;
    expect(typeof configHook).toBe("function");
    const cfg = (configHook as Function)({}, { command: "build", mode: "production" });

    expect(Array.isArray(cfg.resolve?.alias)).toBe(true);
    expect(cfg.optimizeDeps?.exclude).toContain("next/link");
    expect(cfg.optimizeDeps?.exclude).toContain("next-nprogress-bar");
    expect(cfg.optimizeDeps?.exclude).toContain("server-only");
    expect(cfg.define?.["process.env.NEXT_PUBLIC_APP_URL"]).toBeDefined();
    expect(cfg.define?.["process.env.NODE_ENV"]).toBe('"production"');
  });

  it("resolves Next.js imports, stubs, and monorepo resolveFrom directories in resolveId()", async () => {
    const mockResolve = vi.fn().mockResolvedValue({ id: "/frontend/node_modules/lucide-react/index.js" });

    const plugin = nextCompatPlugin({
      stubs: ["server-only"],
      nuqs: true,
      resolveFrom: {
        directories: ["/repo/apps/web"],
        importer: "/repo/frontend/src/main.tsx",
        ignorePrefixes: ["@/"],
      },
    });

    const resolveId = plugin.resolveId as unknown as (
      this: { resolve?: typeof mockResolve },
      source: string,
      importer?: string,
      options?: Record<string, unknown>
    ) => Promise<unknown>;

    const linkResolved = await resolveId.call(
      { resolve: mockResolve },
      "next/link",
      "/repo/apps/web/src/Nav.tsx",
      {}
    );
    expect(typeof linkResolved).toBe("string");
    expect(String(linkResolved)).toMatch(/link/);

    const stubResolved = await resolveId.call(
      { resolve: mockResolve },
      "server-only",
      "/repo/apps/web/src/lib.ts",
      {}
    );
    expect(String(stubResolved)).toMatch(/empty/);

    // External monorepo bare import delegates to frontend importer
    const bareResolved = await resolveId.call(
      { resolve: mockResolve },
      "lucide-react",
      "/repo/apps/web/src/Icon.tsx",
      {}
    );
    expect(mockResolve).toHaveBeenCalledWith(
      "lucide-react",
      "/repo/frontend/src/main.tsx",
      expect.objectContaining({ skipSelf: true })
    );
    expect(bareResolved).toEqual({
      id: "/frontend/node_modules/lucide-react/index.js",
    });

    // Ignored prefix does NOT delegate
    mockResolve.mockClear();
    const ignored = await resolveId.call(
      { resolve: mockResolve },
      "@/components/Button",
      "/repo/apps/web/src/Page.tsx",
      {}
    );
    expect(ignored).toBeNull();
    expect(mockResolve).not.toHaveBeenCalled();
  });

  it("rewrites arbitrary next/font/google imports, ViewTransition, style jsx, and #__next in transform()", () => {
    const plugin = nextCompatPlugin({
      viewTransition: true,
      stripStyleJsx: true,
      rewriteNextRootSelector: true,
    });
    const transform = plugin.transform as (
      code: string,
      id: string
    ) => { code: string; map: null } | null;

    const fontCode = `import { Press_Start_2P, Inter as BodyFont } from "next/font/google";\nexport const p = Press_Start_2P();`;
    const fontOut = transform(fontCode, "/app/src/layout.tsx");
    expect(fontOut?.code).toContain("googleFonts as __nextCompatGoogleFonts_0");
    expect(fontOut?.code).toContain(
      "const { Press_Start_2P, Inter: BodyFont } = __nextCompatGoogleFonts_0;"
    );

    const vtCode = `import { useState, ViewTransition } from "react";\nexport const x = <ViewTransition><style jsx global>{""}</style></ViewTransition>;`;
    const vtOut = transform(vtCode, "/app/src/App.tsx");
    expect(vtOut?.code).toContain("import { useState } from 'react';");
    expect(vtOut?.code).toContain("import { ViewTransition } from");
    expect(vtOut?.code).toContain("<style>");
    expect(vtOut?.code).not.toContain("<style jsx");

    const cssOut = transform("#__next { min-height: 100vh; }", "/app/src/globals.css");
    expect(cssOut?.code).toBe("#__next, #app { min-height: 100vh; }");
  });

  it("defineProcessEnv produces working static and runtime-injected expressions", () => {
    const staticDefs = defineProcessEnv({
      sourceEnv: {
        NEXT_PUBLIC_SITE: "https://static.test",
        SECRET_KEY: "should-not-leak",
        NODE_ENV: "production",
      },
    });
    expect(staticDefs["process.env.NEXT_PUBLIC_SITE"]).toBe(
      '"https://static.test"'
    );
    expect(staticDefs["process.env.SECRET_KEY"]).toBeUndefined();

    const runtimeDefs = defineProcessEnv({
      clientEnvGlobal: "__APP_ENV__",
      inertiaPropsKey: "env",
      env: { NEXT_PUBLIC_API: "https://fallback.test" },
      sourceEnv: {},
    });

    const evalExpr = (expr: string) => new Function(`return (${expr});`)();
    const apiExpr = runtimeDefs["process.env.NEXT_PUBLIC_API"]!;

    // 1. Falls back to build-time default
    expect(evalExpr(apiExpr)).toBe("https://fallback.test");

    // 2. Reads from Inertia #app data-page props
    document.body.innerHTML = `<div id="app" data-page='${JSON.stringify({
      props: { env: { NEXT_PUBLIC_API: "https://inertia.test" } },
    })}'></div>`;
    expect(evalExpr(apiExpr)).toBe("https://inertia.test");

    // 3. Reads from window.__APP_ENV__ object (higher priority)
    (globalThis as Record<string, unknown>).__APP_ENV__ = {
      NEXT_PUBLIC_API: "https://runtime-obj.test",
    };
    expect(evalExpr(apiExpr)).toBe("https://runtime-obj.test");

    // 4. Reads from window.__APP_ENV__ JSON string
    (globalThis as Record<string, unknown>).__APP_ENV__ = JSON.stringify({
      NEXT_PUBLIC_API: "https://runtime-json.test",
    });
    expect(evalExpr(apiExpr)).toBe("https://runtime-json.test");
  });
});
