import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { configureTodosUi, getTodosUiConfig, useTodosEditorProps } from "./todos.ui.config";

describe("todos ui config", () => {
  beforeEach(() => {
    vi.stubGlobal(Symbol.for("nja-todos.ui") as unknown as string, undefined);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("getTodosUiConfig is {} before configureTodosUi", () => {
    expect(getTodosUiConfig()).toEqual({});
  });

  it('configureTodosUi stores the configuration on globalThis under Symbol.for("nja-todos.ui")', () => {
    const config = { selectors: {} };
    configureTodosUi(config);
    expect((globalThis as any)[Symbol.for("nja-todos.ui")]).toBe(config);
    expect(getTodosUiConfig()).toBe(config);
  });

  it("useTodosEditorProps returns {} without configuration", () => {
    const { result } = renderHook(() => useTodosEditorProps({}));
    expect(result.current).toEqual({});
  });

  it("useTodosEditorProps calls the configured hook with the context", () => {
    configureTodosUi({ useEditorProps: (c) => ({ mentionSearchParams: { campaignId: c.scope?.id } }) });
    const { result } = renderHook(() => useTodosEditorProps({ scope: { key: "campaign", id: "c1" } }));
    expect(result.current).toEqual({ mentionSearchParams: { campaignId: "c1" } });
  });
});
