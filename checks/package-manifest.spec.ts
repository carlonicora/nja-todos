import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const manifest = JSON.parse(readFileSync(path.join(__dirname, "..", "package.json"), "utf8"));

describe("package.json", () => {
  it("has no dependencies", () => {
    expect(manifest.dependencies ?? {}).toEqual({});
  });

  it("marks every peer optional", () => {
    for (const peer of Object.keys(manifest.peerDependencies)) {
      expect(manifest.peerDependenciesMeta[peer]).toEqual({ optional: true });
    }
    expect(Object.keys(manifest.peerDependenciesMeta).sort()).toEqual(Object.keys(manifest.peerDependencies).sort());
  });

  it("has a dev copy of every peer", () => {
    for (const peer of Object.keys(manifest.peerDependencies)) {
      expect(manifest.devDependencies[peer], peer).toBeDefined();
    }
  });

  it("exposes exactly the five entry points", () => {
    expect(Object.keys(manifest.exports).sort()).toEqual([
      "./api",
      "./messages/*",
      "./package.json",
      "./seed",
      "./web",
      "./web/core",
    ]);
    expect(manifest.exports["./api"]).toEqual({ types: "./dist/api/index.d.ts", default: "./dist/api/index.js" });
    expect(manifest.exports["./seed"]).toEqual({ types: "./dist/seed/index.d.ts", default: "./dist/seed/index.js" });
    expect(manifest.exports["./web/core"]).toEqual({
      types: "./dist/web/core.d.ts",
      import: "./dist/web/core.mjs",
      require: "./dist/web/core.js",
    });
    expect(manifest.exports["./web"]).toEqual({
      types: "./dist/web/index.d.ts",
      import: "./dist/web/index.mjs",
      require: "./dist/web/index.js",
    });
  });

  it("publishes the folders the package reads at run time", () => {
    expect(manifest.files).toEqual(["dist", "messages", "templates", "i18n", "README.md", "LICENSE"]);
  });

  it("type-checks the examples in the test run", () => {
    expect(manifest.scripts.test).toBe("tsc -p tsconfig.spec.json && vitest run");
  });
});
