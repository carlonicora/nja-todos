import { readFile, writeFile } from "fs/promises";
import { defineConfig } from "tsup";

// Client entry files that need the "use client" directive. /web/core stays server-safe.
const clientEntries = ["dist/web/index.mjs", "dist/web/index.js"];

export default defineConfig({
  entry: { "web/core": "src/web/core.ts", "web/index": "src/web/index.ts" },
  tsconfig: "tsconfig.web.json",
  format: ["cjs", "esm"],
  // Shared chunks: a model imported by both entries exists once per format, so the
  // module registry and instanceof checks see one class.
  splitting: true,
  sourcemap: true,
  clean: false,
  dts: false,
  external: [
    /^@carlonicora\/nextjs-jsonapi(\/.*)?$/,
    "react",
    "react-dom",
    /^react\//,
    "next",
    /^next\//,
    "next-intl",
    /^next-intl\//,
    "react-hook-form",
    /^@hookform\/resolvers(\/.*)?$/,
    "zod",
    "lucide-react",
    "@tanstack/react-table",
    "date-fns",
    /^date-fns\//,
    "uuid",
  ],
  esbuildOptions(options) {
    options.keepNames = true;
    options.jsx = "automatic";
  },
  onSuccess: async () => {
    for (const file of clientEntries) {
      const content = await readFile(file, "utf-8");
      if (!content.startsWith('"use client"')) await writeFile(file, `"use client";\n${content}`);
    }
  },
});
