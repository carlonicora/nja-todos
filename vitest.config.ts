import swc from "unplugin-swc";
import { defineConfig } from "vitest/config";
import { isolatedSpecs } from "./vitest.isolation";

// The API half runs in node with decorator metadata, the web half in jsdom with JSX.
// Each half is split into a shared-registry `fast` project and an `isolated` project for
// the specs that swap the module registry or a global (rule and scan in vitest.isolation.ts).
const API_ROOTS = ["src/api", "src/seed", "src/shared", "checks"];
const WEB_ROOTS = ["src/web"];
const API_INCLUDE = ["src/api/**/*.spec.ts", "src/seed/**/*.spec.ts", "src/shared/**/*.spec.ts", "checks/**/*.spec.ts"];
const WEB_INCLUDE = ["src/web/**/*.spec.{ts,tsx}"];
const ISOLATED_API_SPECS = isolatedSpecs({ cwd: __dirname, roots: API_ROOTS, suffix: /\.spec\.ts$/ });
const ISOLATED_WEB_SPECS = isolatedSpecs({ cwd: __dirname, roots: WEB_ROOTS, suffix: /\.spec\.tsx?$/ });

const sharedTest = {
  globals: true,
  unstubEnvs: true,
  unstubGlobals: true,
  silent: true,
  onConsoleLog: () => false,
  sequence: { shuffle: { files: true, tests: false } },
};
// No raised testTimeout/hookTimeout: time-based code is tested with fake timers (nja-architecture § Testing).
const apiTest = { ...sharedTest, environment: "node" as const, pool: "threads" as const };
const webTest = { ...sharedTest, environment: "jsdom" as const, setupFiles: ["./vitest.setup.ts"] };

export default defineConfig({
  // Oxc does not emit decorator metadata; SWC must be the only TypeScript transform.
  oxc: false,
  plugins: [
    swc.vite({
      include: /\.m?ts$/,
      tsconfigFile: false,
      jsc: {
        parser: { syntax: "typescript", decorators: true },
        transform: { legacyDecorator: true, decoratorMetadata: true },
      },
    }),
    swc.vite({
      include: /\.tsx$/,
      tsconfigFile: false,
      jsc: {
        parser: { syntax: "typescript", tsx: true, decorators: true },
        transform: { legacyDecorator: true, decoratorMetadata: true, react: { runtime: "automatic" } },
      },
    }),
  ],
  test: {
    projects: [
      {
        extends: true,
        test: { ...apiTest, name: "api-fast", isolate: false, include: API_INCLUDE, exclude: ["node_modules", "dist", ...ISOLATED_API_SPECS] },
      },
      ...(ISOLATED_API_SPECS.length === 0
        ? []
        : [{ extends: true, test: { ...apiTest, name: "api-isolated", isolate: true, include: ISOLATED_API_SPECS, exclude: ["node_modules", "dist"] } }]),
      {
        extends: true,
        test: { ...webTest, name: "web-fast", isolate: false, include: WEB_INCLUDE, exclude: ["node_modules", "dist", ...ISOLATED_WEB_SPECS] },
      },
      ...(ISOLATED_WEB_SPECS.length === 0
        ? []
        : [{ extends: true, test: { ...webTest, name: "web-isolated", isolate: true, include: ISOLATED_WEB_SPECS, exclude: ["node_modules", "dist"] } }]),
    ],
  },
});
