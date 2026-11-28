import * as fs from "fs";
import * as path from "path";
import { describe, expect, it } from "vitest";
import { TODOS_MODULE_IDS } from "../shared";
import { TODOS_MODULE_SEED_QUERY, todosModuleSeedQueries } from "../seed";

describe("todosModuleSeedQueries", () => {
  it("returns one module query for Task and one for TaskComment", () => {
    const queries = todosModuleSeedQueries({ featureId: "f1" });

    expect(queries).toHaveLength(2);
    expect(queries.every((entry) => entry.query === TODOS_MODULE_SEED_QUERY)).toBe(true);
    expect(queries[0].queryParams).toEqual({
      moduleId: TODOS_MODULE_IDS.Task,
      moduleName: "Task",
      featureId: "f1",
      isCore: true,
      permissions: JSON.stringify([{ type: "read", value: true }]),
    });
    expect(queries[1].queryParams).toEqual({
      moduleId: TODOS_MODULE_IDS.TaskComment,
      moduleName: "TaskComment",
      featureId: "f1",
      isCore: true,
      permissions: JSON.stringify([{ type: "read", value: true }]),
    });
  });

  it("merges the module and its feature edge, and touches no role", () => {
    expect(TODOS_MODULE_SEED_QUERY).toContain("MERGE (module:Module {id: $moduleId})");
    expect(TODOS_MODULE_SEED_QUERY).toContain("MERGE (module)-[:IN_FEATURE]->(feature)");
    expect(TODOS_MODULE_SEED_QUERY).not.toContain("Role");
    expect(TODOS_MODULE_SEED_QUERY).not.toContain("HAS_PERMISSIONS");
  });

  it("imports nothing from either library", () => {
    for (const file of ["todos.module.seed.ts", "index.ts"]) {
      const source = fs.readFileSync(path.resolve(__dirname, file), "utf8");
      expect(source).not.toContain("@carlonicora/");
    }
  });
});
