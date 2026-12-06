# @kitze/inertia-next-compat

**Run Next.js App Router React codebases unmodified on Laravel (Go, Rust, PHP) + Inertia.js, TanStack Start, or any Vite router with zero component rewrites.**

`@kitze/inertia-next-compat` provides a drop-in Vite plugin and zero-dependency React 19 runtime shims for `next/link`, `next/navigation`, `next/image`, `next/dynamic`, `next/font/*`, `next/headers`, `next/script`, `next/server`, `next/router`, `next-nprogress-bar`, and `<ViewTransition>`.

> **Battle-tested in production:** Extracted from real-world migrations of production Next.js App Router applications (including a 95+ page community platform and content site) moved onto Laravel Rust and Laravel Go backends with Inertia.js, keeping `apps/web/src` 100% untouched.

## Why This Exists

Migrating a mature Next.js frontend to Laravel + Inertia.js, TanStack Start, or a custom Vite stack normally forces you to rewrite hundreds of imports (`next/link`, `next/navigation`, `next/image`, `next/font/google`, `next/dynamic`, `next/script`) across every page and shared component.

Instead, keep your existing React components intact:

1. Add `nextCompatPlugin()` to `vite.config.ts`.
2. Wire your host router (Inertia, TanStack Router, or History API) once in your app entry point.
3. Ship your existing Next.js UI directly from Laravel (PHP, Go, or Rust), TanStack Start, or Vite.

Zero runtime dependencies. React 19 ready. Works in both standalone repos and monorepos.

## Installation

```bash
pnpm add @kitze/inertia-next-compat
```

Peer dependencies:

- `react >= 19` and `react-dom >= 19` (required)
- `@inertiajs/react >= 2` (optional, only when using Inertia)
- `vite >= 5` (optional, only when using `@kitze/inertia-next-compat/vite`)

## Quick Start

### 1. Laravel (PHP, Go, or Rust) + Inertia.js

**`vite.config.ts`**

```ts
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { nextCompatPlugin } from "@kitze/inertia-next-compat/vite";

export default defineConfig({
  plugins: [
    nextCompatPlugin({
      // Optional integrations
      nuqs: true,
      nprogressBar: true,
      geistFonts: true,
      stubs: ["server-only", "next/cache"],

      // Optional runtime NEXT_PUBLIC_* injection from window.__APP_ENV__ or Inertia props
      clientEnvGlobal: "__APP_ENV__",
      inertiaPropsKey: "env",
    }),
    react(),
  ],
});
```

**`resources/js/app.tsx`**

```tsx
import * as inertia from "@inertiajs/react";
import {
  configureNextCompat,
  createInertiaRouterAdapter,
  installHistoryNavigationPatch,
  NextCompatProvider,
} from "@kitze/inertia-next-compat";

// Keep useSearchParams() and usePathname() reactive with nuqs & history.replaceState
installHistoryNavigationPatch();

// Wire Inertia.js once for all next/link and next/navigation imports
configureNextCompat({
  router: createInertiaRouterAdapter(inertia),
  routes: [
    "/blog/[slug]",
    "/docs/[...parts]",
    "/shop/[[...filters]]",
    "/u/[username]/posts/[id]",
  ],
  nonSpaPrefixes: ["/api/", "/oauth/", "/sitemap.xml", "/robots.txt"],
});

inertia.createInertiaApp({
  resolve: async (name) => {
    const pages = import.meta.glob("./pages/**/*.tsx", { eager: true });
    return pages[`./pages/${name}.tsx`];
  },
  layout: () => ({ children }) => (
    <NextCompatProvider>{children}</NextCompatProvider>
  ),
});
```

Every unmodified component importing `next/link`, `next/navigation`, `next/image`, `next/dynamic`, `next/font/google`, or `next/script` now routes through Inertia.js automatically.

### 2. TanStack Router / TanStack Start

No `@inertiajs/react` installation is required. Implement a thin `RouterAdapter` around your TanStack Router instance:

```tsx
import {
  NextCompatProvider,
  type RouterAdapter,
} from "@kitze/inertia-next-compat";
import { useLocation, useParams, useRouter } from "@tanstack/react-router";

export function TanStackNextCompat({ children }: { children: React.ReactNode }) {
  const tsRouter = useRouter();

  const adapter: RouterAdapter = {
    push: (href) => void tsRouter.navigate({ to: href }),
    replace: (href) => void tsRouter.navigate({ to: href, replace: true }),
    refresh: () => void tsRouter.invalidate(),
    back: () => tsRouter.history.back(),
    forward: () => tsRouter.history.forward(),
    prefetch: (href) => void tsRouter.preloadRoute({ to: href }),
    useRouteState: () => {
      const loc = useLocation();
      const params = useParams({ strict: false }) as Record<string, string>;
      return {
        url: loc.href,
        pathname: loc.pathname,
        search: loc.searchStr,
        params,
      };
    },
  };

  return <NextCompatProvider router={adapter}>{children}</NextCompatProvider>;
}
```

### 3. Plain Vite SPA or Custom Router

Out of the box, `@kitze/inertia-next-compat` defaults to `createHistoryRouterAdapter()`, powered by the browser History API plus the reactive `history.pushState` / `replaceState` patch:

```tsx
import {
  NextCompatProvider,
  createHistoryRouterAdapter,
} from "@kitze/inertia-next-compat";

const router = createHistoryRouterAdapter({
  onRefresh: () => window.location.reload(),
});

export function App({ children }: { children: React.ReactNode }) {
  return (
    <NextCompatProvider
      router={router}
      routes={["/posts/[slug]", "/docs/[...slug]"]}
    >
      {children}
    </NextCompatProvider>
  );
}
```

## Shimmed Next.js Modules

| Next.js Module | Subpath Export | Supported APIs and Features |
| --- | --- | --- |
| `next/link` | `@kitze/inertia-next-compat/link` | String and `UrlObject` hrefs, `replace`, `scroll`, `prefetch`, `preserveState`, `preserveScroll`, `legacyBehavior`, `passHref`, `onNavigate`, `onClick` `preventDefault()` respect, modifier-key bypass, external / `mailto:` / `tel:` / `#hash` / `download` / `nonSpaPrefixes` detection, `ref` forwarding |
| `next/navigation` | `@kitze/inertia-next-compat/navigation` | `useRouter` (`push`, `replace`, `back`, `forward`, `refresh`, `prefetch`), reactive `usePathname`, reactive `useSearchParams` (`ReadonlyURLSearchParams` synced with `history.pushState` / `replaceState` for `nuqs`!), `useParams` (`[slug]`, `[...catchAll]`, `[[...optional]]`, Inertia props, adapter params), `useSelectedLayoutSegment`, `useSelectedLayoutSegments`, `redirect`, `permanentRedirect`, `notFound`, `isRedirectError`, `isNotFoundError` |
| `next/router` | `@kitze/inertia-next-compat/navigation` | Aliased to `useRouter` navigation shim |
| `next/image` | `@kitze/inertia-next-compat/image` | String and `StaticImport` (`StaticImageData` / `{ default }`), `fill`, `priority` (`fetchPriority="high"`), `sizes`, `quality`, `placeholder="blur"` + `blurDataURL`, `unoptimized`, `overrideSrc`, custom per-image or global `loader`, `onLoad` and `onLoadingComplete`, `getImageProps`, strips all Next-only DOM props cleanly |
| `next/dynamic` | `@kitze/inertia-next-compat/dynamic` | `React.lazy` + `Suspense`, `loading` fallback, `ssr: false` client mount guard (safe with `renderToString`), default and named export loaders, options-object signature |
| `next/font/google` & `next/font/local` | `@kitze/inertia-next-compat/font` | `googleFonts` ES Proxy + Vite transform supporting all 1,700+ Google Font names, `localFont()`, `GeistSans` / `GeistMono`, returns `{ className, variable, style }` with smart sans/serif/mono fallback stacks |
| `next/headers` | `@kitze/inertia-next-compat/headers` | Browser-safe async `headers()`, `cookies()` (reads `document.cookie` with `get`, `getAll`, `has`, `size`, iterator, no-op `set`/`delete`), `draftMode()` |
| `next/script` | `@kitze/inertia-next-compat/script` | External `src`, inline `children` and `dangerouslySetInnerHTML`, `strategy` (`beforeInteractive`, `afterInteractive`, `lazyOnload`, `worker`), `onLoad`, `onReady`, `onError`, deduplication by `id` and `src` |
| `next/server` | `@kitze/inertia-next-compat/server` | Lightweight `NextRequest` (`nextUrl`, `cookies`), `NextResponse` (`json`, `redirect`, `next`, `rewrite`), `userAgent`, `userAgentFromString` for shared/isomorphic imports |
| `next-nprogress-bar` | `@kitze/inertia-next-compat/nprogress` | Optional (`nprogressBar: true`): `AppProgressBar`, `PagesProgressBar`, and `useRouter` bridge |
| `ViewTransition` | `@kitze/inertia-next-compat/view-transition` | Safe `<ViewTransition>` component and `startViewTransition()` helper falling back cleanly when React experimental `ViewTransition` or `document.startViewTransition` is unavailable |
| Server/cache stubs | `@kitze/inertia-next-compat/empty` | Safe no-op stub for `server-only`, `next/cache` (`cache`, `unstable_cache`, `revalidatePath`, `revalidateTag`, `unstable_noStore`), and any custom `stubs` |

## Seamless `nuqs` Support (History Navigation Patch)

Libraries like [`nuqs`](https://nuqs.47ng.com/) update query parameters via `window.history.replaceState()` without triggering an Inertia visit. By default, Inertia's `usePage().url` does not reflect those mutations.

`@kitze/inertia-next-compat` solves this automatically:

- `installHistoryNavigationPatch()` wraps `window.history.pushState` and `window.history.replaceState` and subscribes to `popstate`.
- `useSearchParams()` and `usePathname()` read from a `useSyncExternalStore` backed by that patch, so `nuqs` updates propagate synchronously everywhere.
- Enable `nuqs: true` in `nextCompatPlugin()` to automatically alias `nuqs/adapters/next/app` to `nuqs/adapters/react`.

## Vite Plugin Options (`@kitze/inertia-next-compat/vite`)

```ts
nextCompatPlugin({
  // Optional built-in aliases
  nprogressBar: false,       // Alias next-nprogress-bar -> ./nprogress
  nuqs: false,               // Alias nuqs/adapters/next/app -> nuqs/adapters/react
  geistFonts: false,         // Alias geist/font/sans & geist/font/mono -> ./font
  stubs: ["server-only", "next/cache"], // Alias to ./empty

  // Optional source transforms
  proxyGoogleFonts: true,    // Rewrite any next/font/google named import via googleFonts Proxy
  viewTransition: false,     // Rewrite `import { ViewTransition } from "react"` to ./view-transition
  stripStyleJsx: false,      // Strip `<style jsx>` / `<style jsx global>` to `<style>`
  rewriteNextRootSelector: false, // Rewrite `#__next` in CSS to `#__next, #app` (or custom selector)

  // Runtime NEXT_PUBLIC_* process.env defines
  clientEnvGlobal: "__APP_ENV__",
  inertiaPropsKey: "env",
  env: { NEXT_PUBLIC_APP_URL: "http://localhost:8000" },
  envKeys: ["NEXT_PUBLIC_POSTHOG_KEY"],

  // Monorepo helper: resolve bare imports from external dirs against frontend/node_modules
  resolveFrom: {
    directories: ["/repo/apps/web", "/repo/packages"],
    importer: "/repo/frontend/src/main.tsx",
    ignorePrefixes: ["@/", "@acme/"],
  },

  // Override any individual shim path
  overrides: {
    image: "/path/to/custom-image-shim.tsx",
  },
});
```

### Runtime `NEXT_PUBLIC_*` Injection

You can also use `defineProcessEnv()` standalone in `vite.config.ts` and `readClientEnv()` in client code:

```ts
// vite.config.ts
import { defineProcessEnv } from "@kitze/inertia-next-compat/vite";

export default defineConfig({
  define: defineProcessEnv({
    clientEnvGlobal: "__APP_ENV__",
    inertiaPropsKey: "env",
    env: { NEXT_PUBLIC_APP_URL: "https://example.com" },
  }),
});
```

```ts
// app runtime
import {
  readClientEnv,
  readClientEnvBool,
  readClientEnvString,
} from "@kitze/inertia-next-compat";

const env = readClientEnv({
  globalKey: "__APP_ENV__",
  defaults: { NEXT_PUBLIC_APP_NAME: "My App" },
});
const betaEnabled = readClientEnvBool("NEXT_PUBLIC_ENABLE_BETA", false);
const apiUrl = readClientEnvString("NEXT_PUBLIC_API_URL", "/api");
```

## Route Pattern Matching (`matchRoute` & `createRouteMatcher`)

Supports full Next.js App Router syntax with automatic specificity ranking (`static` > `[param]` > `[...catchAll]` > `[[...optional]]`) and `(routeGroups)`:

```ts
import { createRouteMatcher, matchRoute } from "@kitze/inertia-next-compat";

const matcher = createRouteMatcher([
  "/docs/[[...slug]]",
  "/docs/[...slug]",
  "/docs/intro",
  "/(marketing)/blog/[slug]",
]);

matcher.match("/docs/intro");          // { id: "/docs/intro", params: {} }
matcher.match("/docs");                // { id: "/docs/[[...slug]]", params: {} }
matcher.match("/docs/guides/inertia"); // { id: "/docs/[...slug]", params: { slug: ["guides", "inertia"] } }
matcher.match("/blog/hello-world");    // { id: "/(marketing)/blog/[slug]", params: { slug: "hello-world" } }

matchRoute("/u/kitze/posts/42", "/u/[username]/posts/[id]");
// { id: "/u/[username]/posts/[id]", pattern: "/u/[username]/posts/[id]", params: { username: "kitze", id: "42" } }
```

## Custom Image Loader

Configure a CDN or optimization loader globally (Cloudflare Images, Imgix, Cloudinary, Bunny, etc.) without touching any `<Image>` component:

```tsx
configureNextCompat({
  imageLoader: ({ src, width, quality }) =>
    `/cdn-cgi/image/width=${width},quality=${quality ?? 80}/${src.replace(/^\//, "")}`,
});
```

## All Package Exports

- `.` (`@kitze/inertia-next-compat`)
- `./vite` (`@kitze/inertia-next-compat/vite`)
- `./link` (`@kitze/inertia-next-compat/link`)
- `./navigation` (`@kitze/inertia-next-compat/navigation`)
- `./image` (`@kitze/inertia-next-compat/image`)
- `./dynamic` (`@kitze/inertia-next-compat/dynamic`)
- `./font` (`@kitze/inertia-next-compat/font`)
- `./headers` (`@kitze/inertia-next-compat/headers`)
- `./script` (`@kitze/inertia-next-compat/script`)
- `./server` (`@kitze/inertia-next-compat/server`)
- `./nprogress` (`@kitze/inertia-next-compat/nprogress`)
- `./view-transition` (`@kitze/inertia-next-compat/view-transition`)
- `./empty` (`@kitze/inertia-next-compat/empty`)

## License

MIT (c) 2026 [Kitze](https://kitze.io)
