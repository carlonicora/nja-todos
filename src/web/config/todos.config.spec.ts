import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { configureTodos, getTodosConfig } from "./todos.config";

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
