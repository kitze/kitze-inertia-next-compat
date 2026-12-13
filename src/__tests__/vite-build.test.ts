// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { build as viteBuild } from "vite";
import { afterEach, describe, expect, it } from "vitest";

import { nextCompatPlugin } from "../vite";

describe("nextCompatPlugin real Vite build integration", () => {
  afterEach(() => {
    delete (globalThis as Record<string, unknown>).__APP_ENV__;
  });

  it("builds production bundle via Vite build() with runtime clientEnvGlobal and inertiaPropsKey", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "next-compat-vite-"));
    try {
      const entryFile = path.join(tmpDir, "entry.js");
      fs.writeFileSync(
        entryFile,
        `export function readApi() { return process.env.NEXT_PUBLIC_API; }\n` +
          `export const nodeEnv = process.env.NODE_ENV;\n`,
        "utf8"
      );

      const output = await viteBuild({
        root: tmpDir,
        logLevel: "silent",
        plugins: [
          nextCompatPlugin({
            clientEnvGlobal: "__APP_ENV__",
            inertiaPropsKey: "env",
            env: { NEXT_PUBLIC_API: "https://fallback.vite" },
            sourceEnv: { NODE_ENV: "production" },
          }),
        ],
        build: {
          write: false,
          minify: false,
          lib: {
            entry: entryFile,
            formats: ["es"],
            fileName: "bundle",
          },
        },
      });

      const chunks = Array.isArray(output) ? output : [output];
      const code = (chunks[0] as { output: Array<{ code?: string }> }).output[0]!
        .code!;
      expect(code).toContain("__nextCompatReadEnv");

      // Execute bundled code directly in Node
      const fn = new Function(
        code
          .replace(/export\s*\{[^}]*\};?/, "return { readApi, nodeEnv };")
          .replace(/export\s+function\s+readApi/, "function readApi")
          .replace(/export\s+const\s+nodeEnv/, "const nodeEnv")
      );
      const mod = fn() as { readApi: () => string; nodeEnv: string };
      expect(mod.nodeEnv).toBe("production");
      expect(mod.readApi()).toBe("https://fallback.vite");

      (globalThis as Record<string, unknown>).__APP_ENV__ = {
        NEXT_PUBLIC_API: "https://global.vite",
      };
      expect(mod.readApi()).toBe("https://global.vite");

      (globalThis as Record<string, unknown>).__APP_ENV__ = JSON.stringify({
        NEXT_PUBLIC_API: "https://global-json.vite",
      });
      expect(mod.readApi()).toBe("https://global-json.vite");
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
