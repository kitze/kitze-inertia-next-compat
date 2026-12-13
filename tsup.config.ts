import { defineConfig } from "tsup";

export default defineConfig([
  {
    entry: {
      vite: "src/vite.ts",
    },
    format: ["esm"],
    dts: true,
    sourcemap: true,
    clean: false,
    splitting: false,
    treeshake: false,
    target: "es2022",
    platform: "node",
    external: ["vite", "node:fs", "node:module", "node:path", "node:url"],
  },
  {
    entry: {
      font: "src/shims/font.ts",
      headers: "src/shims/headers.ts",
      server: "src/shims/server.ts",
      empty: "src/shims/empty.ts",
    },
    format: ["esm"],
    dts: true,
    sourcemap: true,
    clean: false,
    splitting: false,
    treeshake: false,
    target: "es2022",
  },
  {
    entry: {
      index: "src/index.ts",
      link: "src/shims/link.tsx",
      navigation: "src/shims/navigation.ts",
      router: "src/shims/router.tsx",
      image: "src/shims/image.tsx",
      dynamic: "src/shims/dynamic.tsx",
      script: "src/shims/script.tsx",
      nprogress: "src/shims/nprogress.tsx",
      "view-transition": "src/shims/view-transition.tsx",
    },
    format: ["esm"],
    dts: true,
    sourcemap: true,
    clean: false,
    splitting: true,
    treeshake: false,
    target: "es2022",
    external: ["react", "react-dom", "@inertiajs/react"],
    banner: {
      js: '"use client";',
    },
  },
]);
