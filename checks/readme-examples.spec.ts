import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { DOCUMENTED_OPTIONS } from "../examples/options.check";

const ROOT = path.resolve(__dirname, "..");
const README_PATH = path.join(ROOT, "README.md");
const README = existsSync(README_PATH) ? readFileSync(README_PATH, "utf8") : "";
const EXAMPLE_BLOCK = /<!-- example: (examples\/\S+?\.tsx?) -->\n```(?:ts|tsx)\n([\s\S]*?)\n```/g;
const TS_FENCE = /^```(?:ts|tsx)$/gm;
const OPTIONS_TABLE = /<!-- options: (\w+) -->\n\n((?:\|.*\|\n?)+)/g;
const NOT_EMBEDDED = /^examples\/(fixtures\/|messages\/|options\.check\.ts$)/;

const blocks = [...README.matchAll(EXAMPLE_BLOCK)].map((m) => ({ file: m[1], code: m[2] }));
const firstColumn = (table: string) =>
  table
    .trim()
    .split("\n")
    .slice(2)
    .map((row) => row.split("|")[1].trim().replace(/^`|`$/g, ""));
const exampleFiles = (dir: string): string[] =>
  readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((entry) => {
    const relative = `${dir}/${entry.name}`;
    if (entry.isDirectory()) return exampleFiles(relative);
    return /\.tsx?$/.test(entry.name) && !NOT_EMBEDDED.test(relative) ? [relative] : [];
  });

describe("README examples", () => {
  it("exists and has embedded examples", () => {
    expect(README.length).toBeGreaterThan(0);
    expect(blocks.length).toBeGreaterThan(0);
  });

  it("marks every TypeScript code block with its example file", () => {
    expect(blocks.length).toBe([...README.matchAll(TS_FENCE)].length);
  });

  it("embeds every example byte for byte", () => {
    for (const block of blocks) {
      const source = readFileSync(path.join(ROOT, block.file), "utf8").replace(/\n$/, "");
      expect(block.code, block.file).toBe(source);
    }
  });

  it("embeds every example file at least once", () => {
    const embedded = new Set(blocks.map((b) => b.file));
    for (const file of exampleFiles("examples")) expect(embedded.has(file), file).toBe(true);
  });

  it("lists exactly the options of each configuration type", () => {
    const tables = new Map([...README.matchAll(OPTIONS_TABLE)].map((m) => [m[1], firstColumn(m[2])]));
    for (const [group, names] of Object.entries(DOCUMENTED_OPTIONS)) {
      expect(tables.get(group)?.slice().sort(), group).toEqual([...names].sort());
    }
  });

  it("lists every peer with its range", () => {
    const manifest = JSON.parse(readFileSync(path.join(ROOT, "package.json"), "utf8"));
    const table = [...README.matchAll(OPTIONS_TABLE)].find((m) => m[1] === "peers")?.[2] ?? "";
    const rows = table
      .trim()
      .split("\n")
      .slice(2)
      .map((row) => row.split("|").map((c) => c.trim().replace(/^`|`$/g, "")));
    expect(Object.fromEntries(rows.map((r) => [r[1], r[2]]))).toEqual(manifest.peerDependencies);
  });
});
