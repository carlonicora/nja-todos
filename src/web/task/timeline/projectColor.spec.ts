import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { MUTED_PROJECT_COLOR, PROJECT_COLOR_FAMILIES, projectColor, projectColorIndex } from "./projectColor";

describe("project colour", () => {
  it("is stable for an id and always one of the 17", () => {
    const ids = Array.from({ length: 50 }, () => randomUUID());
    const indexes = ids.map(projectColorIndex);
    expect(ids.map(projectColorIndex)).toEqual(indexes);
    expect(indexes.every((index) => Number.isInteger(index) && index >= 0 && index <= 16)).toBe(true);
    expect(new Set(indexes).size).toBeGreaterThanOrEqual(5);
  });

  it("gives both tints of the id's family", () => {
    const family = PROJECT_COLOR_FAMILIES[projectColorIndex("x")];
    expect(projectColor("x")).toEqual({
      span: `bg-${family}-500/50 dark:bg-${family}-500/25`,
      bar: `bg-${family}-500/20 dark:bg-${family}-500/10`,
    });
  });

  it("is muted without a project", () => {
    expect(projectColor(undefined)).toBe(MUTED_PROJECT_COLOR);
  });

  it("writes every class in full, because Tailwind only finds literals", () => {
    const source = readFileSync(resolve(__dirname, "projectColor.ts"), "utf8");
    expect(PROJECT_COLOR_FAMILIES).toHaveLength(17);
    for (const family of PROJECT_COLOR_FAMILIES) {
      expect(source).toContain(`"bg-${family}-500/50 dark:bg-${family}-500/25"`);
      expect(source).toContain(`"bg-${family}-500/20 dark:bg-${family}-500/10"`);
    }
  });
});
