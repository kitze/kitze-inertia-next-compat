import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Alias, Plugin, UserConfig } from "vite";

export type ShimSubpath =
  | "link"
  | "navigation"
  | "router"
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
const RUNTIME_ENV_VIRTUAL_ID = "virtual:kitze-inertia-next-compat/runtime-env";
const RESOLVED_RUNTIME_ENV_VIRTUAL_ID = `\0${RUNTIME_ENV_VIRTUAL_ID}`;
const JS_IDENT_RE = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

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

function collectEnvEntries(options: DefineProcessEnvOptions = {}): {
  collected: Map<string, string>;
  includeNodeEnv: boolean;
  nodeEnv: string;
} {
  const prefix = options.prefix ?? "NEXT_PUBLIC_";
  const sourceEnv =
    options.sourceEnv ?? (typeof process !== "undefined" ? process.env : {});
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

  const nodeEnv = options.nodeEnv ?? sourceEnv.NODE_ENV ?? "production";
  return { collected, includeNodeEnv, nodeEnv };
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

function buildRuntimeEnvVirtualModule(
  clientEnvGlobal?: string,
  inertiaPropsKey?: string
): string {
  const checks: string[] = [];

  if (clientEnvGlobal) {
    const globalJson = JSON.stringify(clientEnvGlobal);
    checks.push(
      `const g = typeof globalThis !== "undefined" ? globalThis[${globalJson}] : undefined;`,
      `let o = g;`,
      `if (typeof g === "string") { try { o = JSON.parse(g); } catch { o = undefined; } }`,
      `if (o && typeof o === "object" && Object.prototype.hasOwnProperty.call(o, key) && o[key] !== undefined) return o[key];`
    );
  }

  if (inertiaPropsKey) {
    const propsKeyJson = JSON.stringify(inertiaPropsKey);
    checks.push(
      `if (typeof document !== "undefined") {`,
      `  const el = document.getElementById("app");`,
      `  const raw = el && el.dataset ? el.dataset.page : undefined;`,
      `  if (raw) {`,
      `    try {`,
      `      const p = JSON.parse(raw);`,
      `      const env = p && p.props ? p.props[${propsKeyJson}] : undefined;`,
      `      if (env && typeof env === "object" && Object.prototype.hasOwnProperty.call(env, key) && env[key] !== undefined) return env[key];`,
      `    } catch {}`,
      `  }`,
      `}`
    );
  }

  return [
    `export function __nextCompatReadEnv(key, fallback) {`,
    ...checks.map((line) => `  ${line}`),
    `  return fallback;`,
    `}`,
  ].join("\n");
}

function rewriteRuntimeProcessEnv(
  code: string,
  collected: Map<string, string>
): string {
  if (collected.size === 0 || !code.includes("process.env.")) {
    return code;
  }

  const validKeys = Array.from(collected.keys())
    .filter((key) => JS_IDENT_RE.test(key))
    .sort((a, b) => b.length - a.length);
  if (validKeys.length === 0) {
    return code;
  }

  const keyGroup = validKeys.map(escapeRegExp).join("|");
  const envRefRe = new RegExp(
    `(^|[^.\\w$])process\\.env\\.(${keyGroup})(?![\\w$])`,
    "g"
  );

  let replaced = false;
  const rewritten = code.replace(
    envRefRe,
    (fullMatch, prefix: string, key: string, offset: number, source: string) => {
      // Do not rewrite assignment targets such as `process.env.KEY = "x"`
      const after = source.slice(offset + fullMatch.length);
      if (/^\s*=(?!=)/.test(after)) {
        return fullMatch;
      }
      replaced = true;
      const fallback = collected.get(key) ?? "";
      return `${prefix}__nextCompatReadEnv(${JSON.stringify(key)}, ${JSON.stringify(fallback)})`;
    }
  );

  if (!replaced) {
    return code;
  }

  return `import { __nextCompatReadEnv } from ${JSON.stringify(RUNTIME_ENV_VIRTUAL_ID)};\n${rewritten}`;
}

/**
 * Generates a Vite `define` map for `process.env.NEXT_PUBLIC_*` (and optionally
 * `process.env.NODE_ENV`) that supports static build-time values as well as
 * runtime injection from `window.__APP_ENV__` or Inertia shared page props.
 */
export function defineProcessEnv(
  options: DefineProcessEnvOptions = {}
): Record<string, string> {
  const { collected, includeNodeEnv, nodeEnv } = collectEnvEntries(options);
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
    { find: /^next\/router$/, replacement: r("router") },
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
  const prevLastIndex = find.lastIndex;
  find.lastIndex = 0;
  try {
    return find.test(source);
  } finally {
    find.lastIndex = prevLastIndex;
  }
}

function stripImportComments(inner: string): string {
  return inner.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
}

const GOOGLE_FONT_IMPORT_RE =
  /import\s*(?!type\b)\{([^{}]*)\}\s*from\s*['"]next\/font\/google['"];?/g;

const SCRIPT_EXT_RE = /\.[cm]?[jt]sx?($|\?)/;

function rewriteGoogleFontImports(code: string, fontShimPath: string): string {
  let counter = 0;
  return code.replace(GOOGLE_FONT_IMPORT_RE, (fullMatch, inner: string) => {
    const cleaned = stripImportComments(inner);
    const bindings: string[] = [];
    const typeBindings: string[] = [];
    for (const part of cleaned.split(",")) {
      const trimmed = part.trim();
      if (!trimmed) continue;
      if (/^type\s+/.test(trimmed)) {
        typeBindings.push(trimmed.replace(/^type\s+/, "").trim());
        continue;
      }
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
    const typeImport =
      typeBindings.length > 0
        ? `import type { ${typeBindings.join(", ")} } from ${JSON.stringify(fontShimPath)};\n`
        : "";
    return `${typeImport}import { googleFonts as ${localVar} } from ${JSON.stringify(fontShimPath)};\nconst { ${bindings.join(", ")} } = ${localVar};`;
  });
}

const REACT_NAMED_IMPORT_RE =
  /import\s*(?!type\b)(?:(\w+)\s*,\s*)?\{([^{}]*)\}\s*from\s*['"]react['"];?/g;

function rewriteViewTransitionImports(
  code: string,
  viewTransitionShimPath: string
): string {
  if (!code.includes("ViewTransition") || !/\bfrom\s+['"]react['"]/.test(code)) {
    return code;
  }

  return code.replace(
    REACT_NAMED_IMPORT_RE,
    (fullMatch, defaultImport: string | undefined, inner: string) => {
      const cleaned = stripImportComments(inner);
      const kept: string[] = [];
      const vtSpecifiers: string[] = [];

      for (const rawItem of cleaned.split(",")) {
        const item = rawItem.trim();
        if (!item) continue;
        if (/^type\s+/.test(item)) {
          kept.push(item);
          continue;
        }
        const aliasMatch = /^ViewTransition\s+as\s+(\w+)$/.exec(item);
        if (aliasMatch) {
          vtSpecifiers.push(`ViewTransition as ${aliasMatch[1]}`);
        } else if (item === "ViewTransition") {
          vtSpecifiers.push("ViewTransition");
        } else {
          kept.push(item);
        }
      }

      if (vtSpecifiers.length === 0) {
        return fullMatch;
      }

      const lines: string[] = [];
      if (defaultImport && kept.length > 0) {
        lines.push(`import ${defaultImport}, { ${kept.join(", ")} } from 'react';`);
      } else if (defaultImport) {
        lines.push(`import ${defaultImport} from 'react';`);
      } else if (kept.length > 0) {
        lines.push(`import { ${kept.join(", ")} } from 'react';`);
      }
      lines.push(
        `import { ${vtSpecifiers.join(", ")} } from ${JSON.stringify(viewTransitionShimPath)};`
      );
      return lines.join("\n");
    }
  );
}

const NEXT_ROOT_ID_RE = /#__next(?![A-Za-z0-9_-])/g;

function splitCssSelectorList(prelude: string): string[] {
  const parts: string[] = [];
  let start = 0;
  let parenDepth = 0;
  let bracketDepth = 0;
  let quote: string | null = null;
  let inComment = false;

  for (let i = 0; i < prelude.length; i += 1) {
    const ch = prelude[i]!;
    const next = prelude[i + 1];

    if (inComment) {
      if (ch === "*" && next === "/") {
        inComment = false;
        i += 1;
      }
      continue;
    }
    if (quote) {
      if (ch === "\\") {
        i += 1;
      } else if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === "/" && next === "*") {
      inComment = true;
      i += 1;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === "(") parenDepth += 1;
    else if (ch === ")") parenDepth = Math.max(0, parenDepth - 1);
    else if (ch === "[") bracketDepth += 1;
    else if (ch === "]") bracketDepth = Math.max(0, bracketDepth - 1);
    else if (ch === "," && parenDepth === 0 && bracketDepth === 0) {
      parts.push(prelude.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(prelude.slice(start));
  return parts;
}

function replaceRootTokenInSelector(
  selector: string,
  targetSelector: string
): string {
  let out = "";
  let quote: string | null = null;
  let inComment = false;
  let segStart = 0;

  for (let i = 0; i < selector.length; i += 1) {
    const ch = selector[i]!;
    const next = selector[i + 1];

    if (inComment) {
      if (ch === "*" && next === "/") {
        inComment = false;
        out += selector.slice(segStart, i + 2);
        segStart = i + 2;
        i += 1;
      }
      continue;
    }
    if (quote) {
      if (ch === "\\") {
        i += 1;
      } else if (ch === quote) {
        quote = null;
        out += selector.slice(segStart, i + 1);
        segStart = i + 1;
      }
      continue;
    }
    if (ch === "/" && next === "*") {
      out += selector.slice(segStart, i).replace(NEXT_ROOT_ID_RE, targetSelector);
      segStart = i;
      inComment = true;
      i += 1;
      continue;
    }
    if (ch === '"' || ch === "'") {
      out += selector.slice(segStart, i).replace(NEXT_ROOT_ID_RE, targetSelector);
      segStart = i;
      quote = ch;
      continue;
    }
  }

  if (inComment || quote) {
    out += selector.slice(segStart);
  } else {
    out += selector.slice(segStart).replace(NEXT_ROOT_ID_RE, targetSelector);
  }
  return out;
}

function normalizeCssWhitespace(s: string): string {
  return s.replace(/\s+/g, " ").trim();
}

function rewriteNextRootSelectors(css: string, targetSelector: string): string {
  let result = "";
  let pos = 0;
  let segStart = 0;
  let quote: string | null = null;
  let inComment = false;
  // Stack tracks whether each open `{` is a conditional at-rule group (`true`,
  // whose children are rules) vs a declaration block (`false`).
  const blockStack: boolean[] = [];

  const isInRuleList = () =>
    blockStack.length === 0 || blockStack[blockStack.length - 1] === true;

  while (pos < css.length) {
    const ch = css[pos]!;
    const next = css[pos + 1];

    if (inComment) {
      if (ch === "*" && next === "/") {
        inComment = false;
        pos += 2;
        continue;
      }
      pos += 1;
      continue;
    }
    if (quote) {
      if (ch === "\\") {
        pos += 2;
        continue;
      }
      if (ch === quote) {
        quote = null;
      }
      pos += 1;
      continue;
    }
    if (ch === "/" && next === "*") {
      inComment = true;
      pos += 2;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      pos += 1;
      continue;
    }

    if (ch === ";") {
      result += css.slice(segStart, pos + 1);
      segStart = pos + 1;
      pos += 1;
      continue;
    }

    if (ch === "}") {
      result += css.slice(segStart, pos + 1);
      segStart = pos + 1;
      if (blockStack.length > 0) {
        blockStack.pop();
      }
      pos += 1;
      continue;
    }

    if (ch === "{") {
      const prelude = css.slice(segStart, pos);
      const trimmedPrelude = prelude
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .trimStart();

      if (trimmedPrelude.startsWith("@")) {
        const isGroupAtRule =
          /^@(?:media|supports|layer|container|document|scope|starting-style)\b/i.test(
            trimmedPrelude
          );
        blockStack.push(isGroupAtRule);
        result += prelude + "{";
      } else {
        const canRewrite = isInRuleList() && prelude.includes("#__next");
        blockStack.push(false);
        if (!canRewrite) {
          result += prelude + "{";
        } else {
          const selectors = splitCssSelectorList(prelude);
          const existingNormalized = new Set(
            selectors.map(normalizeCssWhitespace)
          );
          const outSelectors: string[] = [];
          for (const rawSel of selectors) {
            outSelectors.push(rawSel);
            const replaced = replaceRootTokenInSelector(rawSel, targetSelector);
            if (replaced !== rawSel) {
              const trimmedReplaced = replaced.trim();
              const norm = normalizeCssWhitespace(trimmedReplaced);
              if (!existingNormalized.has(norm)) {
                existingNormalized.add(norm);
                // Preserve trailing whitespace before `{` on the last selector
                const trailingWs = /\s+$/.exec(rawSel)?.[0] ?? "";
                outSelectors[outSelectors.length - 1] = rawSel.replace(
                  /\s+$/,
                  ""
                );
                outSelectors.push(` ${trimmedReplaced}${trailingWs}`);
              }
            }
          }
          result += outSelectors.join(",") + "{";
        }
      }
      segStart = pos + 1;
      pos += 1;
      continue;
    }

    pos += 1;
  }

  result += css.slice(segStart);
  return result;
}

function normalizeFsPath(rawPath: string): string {
  const withoutQuery = rawPath.split(/[?#]/, 1)[0] ?? rawPath;
  const forward = withoutQuery.replace(/\\/g, "/");
  if (forward.length > 1 && forward.endsWith("/")) {
    return forward.replace(/\/+$/, "");
  }
  return forward;
}

function isWithinDirectory(filePath: string, directory: string): boolean {
  const normFile = normalizeFsPath(filePath);
  const normDir = normalizeFsPath(directory);
  if (!normDir) return false;
  if (normFile === normDir) return true;
  const prefix = normDir === "/" ? "/" : `${normDir}/`;
  return normFile.startsWith(prefix);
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
      (options.envKeys && options.envKeys.length > 0) ||
      options.sourceEnv !== undefined ||
      options.envPrefix !== undefined
  );

  const hasRuntimeEnvLookup = Boolean(
    options.clientEnvGlobal || options.inertiaPropsKey
  );

  const envOptions: DefineProcessEnvOptions = {
    clientEnvGlobal: options.clientEnvGlobal,
    inertiaPropsKey: options.inertiaPropsKey,
    env: options.env,
    keys: options.envKeys,
    prefix: options.envPrefix,
    sourceEnv: options.sourceEnv,
  };

  let collectedRuntimeEnv = shouldDefineEnv
    ? collectEnvEntries(envOptions).collected
    : new Map<string, string>();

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
        const { collected, includeNodeEnv, nodeEnv } =
          collectEnvEntries(envOptions);
        collectedRuntimeEnv = collected;

        const defines: Record<string, string> = {};
        for (const [key, fallback] of collected.entries()) {
          // Keep esbuild-compatible JSON values in `define`; when runtime lookup
          // (`clientEnvGlobal` / `inertiaPropsKey`) is enabled, our `pre`
          // `transform()` rewrites `process.env.<KEY>` to virtual module calls
          // before Vite's define plugin runs.
          defines[`process.env.${key}`] = JSON.stringify(fallback);
        }
        if (includeNodeEnv) {
          defines["process.env.NODE_ENV"] = JSON.stringify(nodeEnv);
        }
        cfg.define = defines;
      }

      return cfg;
    },

    async resolveId(source, importer, resolveOptions) {
      if (
        source === RUNTIME_ENV_VIRTUAL_ID ||
        source === RESOLVED_RUNTIME_ENV_VIRTUAL_ID
      ) {
        return RESOLVED_RUNTIME_ENV_VIRTUAL_ID;
      }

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
          isWithinDirectory(importer, dir)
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

    load(id) {
      if (id === RESOLVED_RUNTIME_ENV_VIRTUAL_ID) {
        return buildRuntimeEnvVirtualModule(
          options.clientEnvGlobal,
          options.inertiaPropsKey
        );
      }
      return null;
    },

    transform(code, id) {
      let next = code;
      let changed = false;

      if (SCRIPT_EXT_RE.test(id)) {
        if (
          shouldDefineEnv &&
          hasRuntimeEnvLookup &&
          next.includes("process.env.")
        ) {
          const rewritten = rewriteRuntimeProcessEnv(next, collectedRuntimeEnv);
          if (rewritten !== next) {
            next = rewritten;
            changed = true;
          }
        }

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
        const rewritten = rewriteNextRootSelectors(next, targetSelector);
        if (rewritten !== next) {
          next = rewritten;
          changed = true;
        }
      }

      return changed ? { code: next, map: null } : null;
    },
  };
}

export default nextCompatPlugin;
