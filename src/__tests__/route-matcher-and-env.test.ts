import { afterEach, describe, expect, it } from "vitest";

import {
  createRouteMatcher,
  matchRoute,
  readClientEnv,
  readClientEnvBool,
  readClientEnvNumber,
  readClientEnvString,
} from "../index";

describe("route-matcher", () => {
  it("ranks static > [dynamic] > [...catchAll] > [[...optional]] regardless of input order", () => {
    const matcher = createRouteMatcher([
      "/docs/[[...slug]]",
      "/docs/[...slug]",
      "/docs/[slug]",
      "/docs/getting-started",
      "/docs",
    ]);

    expect(matcher.match("/docs")).toEqual({
      id: "/docs",
      pattern: "/docs",
      params: {},
    });

    expect(matcher.match("/docs/getting-started")).toEqual({
      id: "/docs/getting-started",
      pattern: "/docs/getting-started",
      params: {},
    });

    expect(matcher.match("/docs/api")).toEqual({
      id: "/docs/[slug]",
      pattern: "/docs/[slug]",
      params: { slug: "api" },
    });

    expect(matcher.match("/docs/guides/inertia")).toEqual({
      id: "/docs/[...slug]",
      pattern: "/docs/[...slug]",
      params: { slug: ["guides", "inertia"] },
    });
  });

  it("handles optional catch-all at root and nested paths, route groups, decoding, and query/hash stripping", () => {
    const rootOpt = createRouteMatcher(["/[[...slug]]"]);
    expect(rootOpt.match("/")).toEqual({
      id: "/[[...slug]]",
      pattern: "/[[...slug]]",
      params: {},
    });
    expect(rootOpt.match("/a/b/c?foo=1#top")).toEqual({
      id: "/[[...slug]]",
      pattern: "/[[...slug]]",
      params: { slug: ["a", "b", "c"] },
    });

    const grouped = matchRoute("/blog/hello%20world/", "/(marketing)/blog/[slug]");
    expect(grouped).toEqual({
      id: "/(marketing)/blog/[slug]",
      pattern: "/(marketing)/blog/[slug]",
      params: { slug: "hello world" },
    });

    // Malformed URI percent encoding does not throw
    const malformed = matchRoute("/blog/%E0%A4%A", "/blog/[slug]");
    expect(malformed?.params).toEqual({ slug: "%E0%A4%A" });

    // Catch-all requires at least 1 segment
    expect(matchRoute("/files", "/files/[...path]")).toBeNull();
    expect(matchRoute("/files/a/b.png", "/files/[...path]")?.params).toEqual({
      path: ["a", "b.png"],
    });
  });

  it("supports custom route ids and preserveOrder", () => {
    const matcher = createRouteMatcher(
      [
        { id: "first", pattern: "/items/[id]" },
        { id: "second", pattern: "/items/new" },
      ],
      { preserveOrder: true }
    );
    expect(matcher.match("/items/new")?.id).toBe("first");
  });
});

describe("readClientEnv", () => {
  afterEach(() => {
    delete (globalThis as Record<string, unknown>).__APP_ENV__;
    delete (globalThis as Record<string, unknown>).__CUSTOM_RUNTIME_ENV__;
  });

  it("reads from window global object, JSON string, source override, and defaults with proper precedence", () => {
    (globalThis as Record<string, unknown>).__APP_ENV__ = {
      NEXT_PUBLIC_APP_NAME: "FromWindow",
      NEXT_PUBLIC_FEATURE_FLAG: "true",
      NEXT_PUBLIC_MAX_ITEMS: "42",
    };

    const env = readClientEnv({
      defaults: {
        NEXT_PUBLIC_APP_NAME: "DefaultName",
        NEXT_PUBLIC_FALLBACK: "kept",
      },
      source: {
        NEXT_PUBLIC_FROM_INERTIA: "yes",
      },
    });

    expect(env.NEXT_PUBLIC_APP_NAME).toBe("FromWindow");
    expect(env.NEXT_PUBLIC_FALLBACK).toBe("kept");
    expect(env.NEXT_PUBLIC_FROM_INERTIA).toBe("yes");
    expect(readClientEnvBool("NEXT_PUBLIC_FEATURE_FLAG", false)).toBe(true);
    expect(readClientEnvNumber("NEXT_PUBLIC_MAX_ITEMS", 10)).toBe(42);
    expect(readClientEnvString("NEXT_PUBLIC_APP_NAME", "x")).toBe("FromWindow");
    expect(readClientEnvString("NEXT_PUBLIC_MISSING", "fallback")).toBe(
      "fallback"
    );
  });

  it("parses JSON string globals and tolerates malformed JSON safely", () => {
    (globalThis as Record<string, unknown>).__CUSTOM_RUNTIME_ENV__ =
      JSON.stringify({
        NEXT_PUBLIC_ENABLE_BETA: false,
        NEXT_PUBLIC_LIMIT: 7,
      });

    expect(
      readClientEnvBool("NEXT_PUBLIC_ENABLE_BETA", true, {
        globalKey: "__CUSTOM_RUNTIME_ENV__",
      })
    ).toBe(false);
    expect(
      readClientEnvNumber("NEXT_PUBLIC_LIMIT", 0, {
        globalKey: "__CUSTOM_RUNTIME_ENV__",
      })
    ).toBe(7);

    // Malformed JSON falls back cleanly
    (globalThis as Record<string, unknown>).__CUSTOM_RUNTIME_ENV__ =
      "{not-valid-json";
    expect(
      readClientEnvString("NEXT_PUBLIC_LIMIT", "safe", {
        globalKey: "__CUSTOM_RUNTIME_ENV__",
      })
    ).toBe("safe");
  });
});
