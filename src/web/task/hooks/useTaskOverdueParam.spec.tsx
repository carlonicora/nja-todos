import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { useTaskOverdueParam } from "./useTaskOverdueParam";

describe("useTaskOverdueParam", () => {
  let initialAddress: string;

  beforeEach(() => {
    initialAddress = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  });

  // The address is shared by every test in the worker: put it back so nothing leaks.
  afterEach(() => {
    window.history.replaceState(null, "", initialAddress);
  });

  it("reads overdue=true from the address", () => {
    window.history.replaceState(null, "", "/tasks?overdue=true&tab=assigned");

    const { result } = renderHook(() => useTaskOverdueParam());

    expect(result.current.overdue).toBe(true);
    expect(result.current.ready).toBe(true);
  });

  it("is false without the parameter or with another value", () => {
    window.history.replaceState(null, "", "/tasks");
    const without = renderHook(() => useTaskOverdueParam());
    expect(without.result.current.overdue).toBe(false);
    expect(without.result.current.ready).toBe(true);
    without.unmount();

    window.history.replaceState(null, "", "/tasks?overdue=1");
    const other = renderHook(() => useTaskOverdueParam());
    expect(other.result.current.overdue).toBe(false);
    expect(other.result.current.ready).toBe(true);
  });

  it("setOverdue(true) adds the parameter and keeps the others", () => {
    window.history.replaceState(null, "", "/tasks?tab=created#x");
    const { result } = renderHook(() => useTaskOverdueParam());

    act(() => result.current.setOverdue(true));

    const search = new URLSearchParams(window.location.search);
    expect(search.get("tab")).toBe("created");
    expect(search.get("overdue")).toBe("true");
    expect(window.location.hash).toBe("#x");
    expect(window.location.pathname).toBe("/tasks");
    expect(result.current.overdue).toBe(true);
  });

  it("setOverdue(false) removes only its own parameter", () => {
    window.history.replaceState(null, "", "/tasks?overdue=true&tab=created");
    const { result } = renderHook(() => useTaskOverdueParam());

    act(() => result.current.setOverdue(false));

    expect(window.location.search).toBe("?tab=created");
    expect(result.current.overdue).toBe(false);
  });
});
