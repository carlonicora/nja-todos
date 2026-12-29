import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  configureTodos,
  getProjectRelationships,
  getTodosConfig,
  type TodosWebRelationshipConfig,
} from "./todos.config";

describe("todos web config", () => {
  beforeEach(() => {
    vi.stubGlobal(Symbol.for("nja-todos.config") as unknown as string, undefined);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("getTodosConfig throws before configureTodos is called", () => {
    expect(() => getTodosConfig()).toThrow("nja-todos: configureTodos() was not called");
  });

  it('configureTodos stores the configuration on globalThis under Symbol.for("nja-todos.config")', () => {
    const config = { relationships: [] };
    configureTodos(config);
    expect((globalThis as any)[Symbol.for("nja-todos.config")]).toBe(config);
    expect(getTodosConfig()).toBe(config);
  });

  it("a second configureTodos call replaces the first", () => {
    configureTodos({ relationships: [] });
    configureTodos({ relationships: [], pageUrl: "/tasks" });
    expect(getTodosConfig().pageUrl).toBe("/tasks");
  });
});

describe("getProjectRelationships", () => {
  const relationship = (key: string): TodosWebRelationshipConfig => ({
    key,
    module: () => ({ name: key }) as unknown as ReturnType<TodosWebRelationshipConfig["module"]>,
    cardinality: "one",
  });
  const a = relationship("a");
  const b = { ...relationship("b"), project: true };
  const c = { ...relationship("c"), project: true };

  beforeEach(() => {
    vi.stubGlobal(Symbol.for("nja-todos.config") as unknown as string, undefined);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("returns the links marked as projects, in the configured order", () => {
    configureTodos({ relationships: [a, b, c] });
    expect(getProjectRelationships()).toEqual([b, c]);
  });

  it("returns nothing when no link is marked", () => {
    configureTodos({ relationships: [a] });
    expect(getProjectRelationships()).toEqual([]);
  });
});
