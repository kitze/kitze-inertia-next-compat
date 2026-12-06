import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Alias, Plugin, UserConfig } from "vite";

export type ShimSubpath =
  | "link"
  | "navigation"
  | "image"
  | "dynamic"
  | "font"
  | "headers"
  | "script"
  | "server"
  | "nprogress"
  | "view-transition"
  | "empty";

export interface DefineProcessEnvOptions {
  /**
   * Window/globalThis key holding runtime client env (object or JSON string),
   * e.g. `"__APP_ENV__"`. When provided, generated `define` entries check
   * `globalThis[clientEnvGlobal]` at runtime before falling back to the
   * build-time value.
   */
  clientEnvGlobal?: string;
  /**
   * Optional Inertia shared page props key (e.g. `"env"`) to inspect on
   * `#app[data-page]` when `clientEnvGlobal` does not contain the variable.
   */
  inertiaPropsKey?: string;
  /** Explicit key/value defaults to expose under `process.env.*`. */
  env?: Record<string, string | undefined>;
  /** Additional env var keys to read from `sourceEnv` (even if not matching `prefix`). */
  keys?: readonly string[];
  /** Prefix scanned from `sourceEnv` (default: `"NEXT_PUBLIC_"`). */
  prefix?: string;
  /** Build-time environment source (default: `process.env`). */
  sourceEnv?: Record<string, string | undefined>;
  /** Whether to define `process.env.NODE_ENV` (default: true). */
  includeNodeEnv?: boolean;
  /** Explicit value for `process.env.NODE_ENV`. */
  nodeEnv?: string;
}

export interface MonorepoResolveOptions {
  /** Absolute directory prefixes whose files should resolve bare imports via `importer`. */
  directories: readonly string[];
  /** Absolute path to a file inside the Vite frontend (e.g. `frontend/src/main.tsx`). */
  importer: string;
  /** Import specifier prefixes to leave untouched (e.g. `["@/", "@acme/"]`). */
  ignorePrefixes?: readonly string[];
}

export interface NextCompatVitePluginOptions {
  /** Alias `next-nprogress-bar` to `@kitze/inertia-next-compat/nprogress` (default: false). */
  nprogressBar?: boolean;
  /** Alias `nuqs/adapters/next/app` to `nuqs/adapters/react` (default: false). */
  nuqs?: boolean;
  /** Alias `geist/font/sans` & `geist/font/mono` to `@kitze/inertia-next-compat/font` (default: false). */
  geistFonts?: boolean;
  /**
   * Module specifiers (string or RegExp) to alias to `@kitze/inertia-next-compat/empty`
   * (for example `["server-only", "next/cache", "@acme/db"]`).
   */
  stubs?: readonly (string | RegExp)[];
  /**
   * Rewrite arbitrary named imports from `next/font/google` through the runtime
   * `googleFonts` Proxy so any of the 1,700+ Google Font names work without
   * missing-export errors (default: true).
   */
  proxyGoogleFonts?: boolean;
  /**
   * Rewrite `import { ViewTransition } from "react"` to
   * `@kitze/inertia-next-compat/view-transition` (default: false).
   */
  viewTransition?: boolean;
  /** Strip `<style jsx>` / `<style jsx global>` attributes to plain `<style>` (default: false). */
  stripStyleJsx?: boolean;
  /**
   * Rewrite `#__next` CSS selectors to `#__next, #app` (or `#__next, <string>`
   * when a custom selector string is given) (default: false).
   */
  rewriteNextRootSelector?: boolean | string;
  /**
   * Window global key for runtime `NEXT_PUBLIC_*` injection via `defineProcessEnv`
   * (e.g. `"__APP_ENV__"`).
   */
  clientEnvGlobal?: string;
  /** Optional Inertia shared props key for `defineProcessEnv` (e.g. `"env"`). */
  inertiaPropsKey?: string;
  /** Explicit `NEXT_PUBLIC_*` fallback values passed to `defineProcessEnv`. */
  env?: Record<string, string | undefined>;
  /** Additional env var keys passed to `defineProcessEnv`. */
  envKeys?: readonly string[];
  /** Prefix scanned by `defineProcessEnv` (default: `"NEXT_PUBLIC_"`). */
  envPrefix?: string;
  /** Build-time source env passed to `defineProcessEnv` (defaults to `process.env`). */
  sourceEnv?: Record<string, string | undefined>;
  /** Override any resolved shim file path with a custom module path. */
  overrides?: Partial<Record<ShimSubpath, string>>;
  /**
   * Resolve bare npm package imports from external monorepo directories
   * (e.g. `../apps/web`, `../packages`) against the Vite frontend's `node_modules`.
   */
  resolveFrom?: MonorepoResolveOptions;
}

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const requireFromHere = createRequire(import.meta.url);
const PACKAGE_NAME = "@kitze/inertia-next-compat";

/**
 * Resolves a `@kitze/inertia-next-compat/<subpath>` shim cleanly to its
 * concrete on-disk module path in built consumer installs, monorepos, and local
 * TypeScript source trees.
 */
export function resolveShimTarget(
  subpath: ShimSubpath,
  overrides?: Partial<Record<ShimSubpath, string>>
): string {
  const custom = overrides?.[subpath];
  if (custom) {
    return custom;
  }

  // 1. Built package (`dist/vite.js` alongside `dist/<subpath>.js`)
  const distFile = path.resolve(currentDir, `${subpath}.js`);
  if (fs.existsSync(distFile)) {
    return distFile;
  }

  // 2. Source checkout (`src/vite.ts` alongside `src/shims/<subpath>.{tsx,ts}`)
  const srcTsxFile = path.resolve(currentDir, "shims", `${subpath}.tsx`);
  if (fs.existsSync(srcTsxFile)) {
    return srcTsxFile;
  }
  const srcTsFile = path.resolve(currentDir, "shims", `${subpath}.ts`);
  if (fs.existsSync(srcTsFile)) {
    return srcTsFile;
  }

  // 3. Node package subpath resolution fallback
  try {
    return requireFromHere.resolve(`${PACKAGE_NAME}/${subpath}`);
  } catch {
    return `${PACKAGE_NAME}/${subpath}`;
  }
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function toExactMatcher(specifier: string | RegExp): RegExp {
  if (specifier instanceof RegExp) {
    return specifier;
  }
  return new RegExp(`^${escapeRegExp(specifier)}$`);
}

function buildRuntimeEnvExpression(
  key: string,
  fallback: string,
  clientEnvGlobal?: string,
  inertiaPropsKey?: string
): string {
  if (!clientEnvGlobal && !inertiaPropsKey) {
    return JSON.stringify(fallback);
  }

  const keyJson = JSON.stringify(key);
  const fallbackJson = JSON.stringify(fallback);
  const parts: string[] = [];

  if (clientEnvGlobal) {
    const globalJson = JSON.stringify(clientEnvGlobal);
    parts.push(
      `var g=typeof globalThis!=="undefined"?globalThis[${globalJson}]:undefined;` +
        `var o=typeof g==="string"?(function(){try{return JSON.parse(g)}catch(e){return undefined}})():g;` +
        `if(o&&typeof o==="object"&&${keyJson} in o&&o[${keyJson}]!==undefined)return o[${keyJson}];`
    );
  }

  if (inertiaPropsKey) {
    const propsKeyJson = JSON.stringify(inertiaPropsKey);
    parts.push(
      `if(typeof document!=="undefined"){` +
        `var el=document.getElementById("app");` +
        `var raw=el&&el.dataset?el.dataset.page:undefined;` +
        `if(raw){try{var p=JSON.parse(raw);var env=p&&p.props?p.props[${propsKeyJson}]:undefined;` +
        `if(env&&typeof env==="object"&&${keyJson} in env&&env[${keyJson}]!==undefined)return env[${keyJson}];}catch(e){}}}`
    );
  }

  return `(function(){${parts.join("")}return ${fallbackJson};})()`;
}

/**
 * Generates a Vite `define` map for `process.env.NEXT_PUBLIC_*` (and optionally
 * `process.env.NODE_ENV`) that supports static build-time values as well as
 * runtime injection from `window.__APP_ENV__` or Inertia shared page props.
 */
export function defineProcessEnv(
  options: DefineProcessEnvOptions = {}
): Record<string, string> {
  const prefix = options.prefix ?? "NEXT_PUBLIC_";
  const sourceEnv =
    options.sourceEnv ??
    (typeof process !== "undefined" ? process.env : {});
  const includeNodeEnv = options.includeNodeEnv ?? true;

  const collected = new Map<string, string>();

  if (prefix) {
    for (const [key, value] of Object.entries(sourceEnv)) {
      if (key.startsWith(prefix)) {
        collected.set(key, value ?? "");
      }
    }
  }

  if (options.keys) {
    for (const key of options.keys) {
      if (!collected.has(key)) {
        collected.set(key, sourceEnv[key] ?? "");
      }
    }
  }

  if (options.env) {
    for (const [key, value] of Object.entries(options.env)) {
      collected.set(key, value ?? sourceEnv[key] ?? "");
    }
  }

  const defines: Record<string, string> = {};

  for (const [key, fallback] of collected.entries()) {
    defines[`process.env.${key}`] = buildRuntimeEnvExpression(
      key,
      fallback,
      options.clientEnvGlobal,
      options.inertiaPropsKey
    );
  }

  if (includeNodeEnv) {
    const nodeEnv = options.nodeEnv ?? sourceEnv.NODE_ENV ?? "production";
    defines["process.env.NODE_ENV"] = JSON.stringify(nodeEnv);
  }

  return defines;
}

/**
 * Builds the Vite `resolve.alias` entries for Next.js App Router shims and
 * optional module stubs.
 */
export function createNextCompatAliases(
  options: NextCompatVitePluginOptions = {}
): Alias[] {
  const r = (subpath: ShimSubpath) =>
    resolveShimTarget(subpath, options.overrides);

  const aliases: Alias[] = [
    { find: /^next\/link$/, replacement: r("link") },
    { find: /^next\/navigation$/, replacement: r("navigation") },
    { find: /^next\/router$/, replacement: r("navigation") },
    { find: /^next\/image$/, replacement: r("image") },
    { find: /^next\/legacy\/image$/, replacement: r("image") },
    { find: /^next\/dynamic$/, replacement: r("dynamic") },
    { find: /^next\/font\/google$/, replacement: r("font") },
    { find: /^next\/font\/local$/, replacement: r("font") },
    { find: /^next\/headers$/, replacement: r("headers") },
    { find: /^next\/script$/, replacement: r("script") },
    { find: /^next\/server$/, replacement: r("server") },
  ];

  if (options.nprogressBar) {
    aliases.push({
      find: /^next-nprogress-bar$/,
      replacement: r("nprogress"),
    });
  }

  if (options.nuqs) {
    aliases.push({
      find: /^nuqs\/adapters\/next\/app$/,
      replacement: "nuqs/adapters/react",
    });
  }

  if (options.geistFonts) {
    const fontPath = r("font");
    aliases.push(
      { find: /^geist\/font\/sans$/, replacement: fontPath },
      { find: /^geist\/font\/mono$/, replacement: fontPath }
    );
  }

  if (options.stubs && options.stubs.length > 0) {
    const emptyPath = r("empty");
    for (const stub of options.stubs) {
      aliases.push({
        find: toExactMatcher(stub),
        replacement: emptyPath,
      });
    }
  }

  return aliases;
}

function matchesAlias(find: string | RegExp, source: string): boolean {
  if (typeof find === "string") {
    return source === find;
  }
  return find.test(source);
}

const GOOGLE_FONT_IMPORT_RE =
  /import\s*(?!type\b)\{([\s\S]*?)\}\s*from\s*['"]next\/font\/google['"];?/g;

const SCRIPT_EXT_RE = /\.[cm]?[jt]sx?($|\?)/;

function rewriteGoogleFontImports(code: string, fontShimPath: string): string {
  let counter = 0;
  return code.replace(GOOGLE_FONT_IMPORT_RE, (fullMatch, inner: string) => {
    const bindings: string[] = [];
    for (const part of inner.split(",")) {
      const trimmed = part.trim();
      if (!trimmed || trimmed.startsWith("type ")) continue;
      const asMatch = /^(\w+)\s+as\s+(\w+)$/.exec(trimmed);
      if (asMatch) {
        bindings.push(`${asMatch[1]}: ${asMatch[2]}`);
      } else if (/^\w+$/.test(trimmed)) {
        bindings.push(trimmed);
      }
    }
    if (bindings.length === 0) {
      return fullMatch;
    }
    const localVar = `__nextCompatGoogleFonts_${counter++}`;
    return `import { googleFonts as ${localVar} } from ${JSON.stringify(fontShimPath)};\nconst { ${bindings.join(", ")} } = ${localVar};`;
  });
}

function rewriteViewTransitionImports(
  code: string,
  viewTransitionShimPath: string
): string {
  if (!code.includes("ViewTransition") || !/\bfrom\s+['"]react['"]/.test(code)) {
    return code;
  }

  return code
    .replace(
      /import\s*\{\s*ViewTransition\s*\}\s*from\s*['"]react['"];?/g,
      `import { ViewTransition } from ${JSON.stringify(viewTransitionShimPath)};`
    )
    .replace(
      /import\s*\{([^}]*\bViewTransition\b[^}]*)\}\s*from\s*['"]react['"];?/g,
      (_match, inner: string) => {
        const kept = inner
          .split(",")
          .map((item) => item.trim())
          .filter((item) => item.length > 0 && item !== "ViewTransition");
        const reactImport = kept.length
          ? `import { ${kept.join(", ")} } from 'react';\n`
          : "";
        return `${reactImport}import { ViewTransition } from ${JSON.stringify(viewTransitionShimPath)};`;
      }
    );
}

/**
 * Vite plugin that aliases Next.js App Router modules (`next/link`,
 * `next/navigation`, `next/image`, `next/dynamic`, `next/font/*`,
 * `next/headers`, `next/script`, `next/server`, `next/router`) to
 * `@kitze/inertia-next-compat` runtime shims with optional module stubs,
 * `next-nprogress-bar`, `nuqs`, Google Font proxy rewriting, and runtime
 * `NEXT_PUBLIC_*` env injection.
 */
export function nextCompatPlugin(
  options: NextCompatVitePluginOptions = {}
): Plugin {
  const aliases = createNextCompatAliases(options);
  const fontShimPath = resolveShimTarget("font", options.overrides);
  const viewTransitionShimPath = resolveShimTarget(
    "view-transition",
    options.overrides
  );
  const proxyGoogleFonts = options.proxyGoogleFonts ?? true;

  const optimizeDepsExclude = [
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
    ...(options.nprogressBar ? ["next-nprogress-bar"] : []),
    ...(options.geistFonts ? ["geist/font/sans", "geist/font/mono"] : []),
    ...(options.stubs
      ? options.stubs.filter((s): s is string => typeof s === "string")
      : []),
  ];

  const shouldDefineEnv = Boolean(
    options.clientEnvGlobal ||
      options.inertiaPropsKey ||
      options.env ||
      (options.envKeys && options.envKeys.length > 0)
  );

  return {
    name: "kitze-inertia-next-compat",
    enforce: "pre",

    config(): UserConfig {
      const cfg: UserConfig = {
        resolve: {
          alias: aliases,
        },
        optimizeDeps: {
          exclude: optimizeDepsExclude,
        },
      };

      if (shouldDefineEnv) {
        cfg.define = defineProcessEnv({
          clientEnvGlobal: options.clientEnvGlobal,
          inertiaPropsKey: options.inertiaPropsKey,
          env: options.env,
          keys: options.envKeys,
          prefix: options.envPrefix,
          sourceEnv: options.sourceEnv,
        });
      }

      return cfg;
    },

    async resolveId(source, importer, resolveOptions) {
      for (const alias of aliases) {
        if (matchesAlias(alias.find, source)) {
          if (path.isAbsolute(alias.replacement)) {
            return alias.replacement;
          }
          if (typeof this?.resolve === "function") {
            return this.resolve(alias.replacement, importer, {
              ...resolveOptions,
              skipSelf: true,
            });
          }
          return alias.replacement;
        }
      }

      const resolveFrom = options.resolveFrom;
      if (resolveFrom && importer && importer !== resolveFrom.importer) {
        if (
          source.startsWith(".") ||
          source.startsWith("/") ||
          source.startsWith("\0") ||
          source.startsWith("node:") ||
          resolveFrom.ignorePrefixes?.some((prefix) =>
            source.startsWith(prefix)
          )
        ) {
          return null;
        }

        const isExternalDir = resolveFrom.directories.some((dir) =>
          importer.startsWith(dir)
        );
        if (isExternalDir && typeof this?.resolve === "function") {
          const resolved = await this.resolve(source, resolveFrom.importer, {
            ...resolveOptions,
            skipSelf: true,
          });
          if (resolved) {
            return resolved;
          }
        }
      }

      return null;
    },

    transform(code, id) {
      let next = code;
      let changed = false;

      if (SCRIPT_EXT_RE.test(id)) {
        if (proxyGoogleFonts && next.includes("next/font/google")) {
          const rewritten = rewriteGoogleFontImports(next, fontShimPath);
          if (rewritten !== next) {
            next = rewritten;
            changed = true;
          }
        }

        if (options.viewTransition && next.includes("ViewTransition")) {
          const rewritten = rewriteViewTransitionImports(
            next,
            viewTransitionShimPath
          );
          if (rewritten !== next) {
            next = rewritten;
            changed = true;
          }
        }

        if (options.stripStyleJsx && next.includes("<style jsx")) {
          const rewritten = next.replace(
            /<style\s+jsx(?:\s+global)?\s*>/g,
            "<style>"
          );
          if (rewritten !== next) {
            next = rewritten;
            changed = true;
          }
        }
      }

      if (
        options.rewriteNextRootSelector &&
        /\.css($|\?)/.test(id) &&
        next.includes("#__next")
      ) {
        const targetSelector =
          typeof options.rewriteNextRootSelector === "string"
            ? options.rewriteNextRootSelector
            : "#app";
        if (!next.includes(targetSelector)) {
          const rewritten = next.replace(
            /#__next/g,
            `#__next, ${targetSelector}`
          );
          if (rewritten !== next) {
            next = rewritten;
            changed = true;
          }
        }
      }

      return changed ? { code: next, map: null } : null;
    },
  };
}

export default nextCompatPlugin;
