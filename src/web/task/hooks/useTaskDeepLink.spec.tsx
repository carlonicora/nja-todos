import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { configureTodos, type TaskScope } from "../../config/todos.config";
import { TaskProvider, useTaskContext } from "../contexts/TaskContext";
import { useTaskDeepLink } from "./useTaskDeepLink";

const mocks = vi.hoisted(() => ({ findOne: vi.fn(), showError: vi.fn(), errorToast: vi.fn() }));

vi.mock("../data/TaskService", () => ({ TaskService: { findOne: mocks.findOne } }));
vi.mock("@carlonicora/nextjs-jsonapi/core", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@carlonicora/nextjs-jsonapi/core")>()),
  showError: mocks.showError,
  Modules: { Task: { name: "tasks" }, TaskComment: { name: "taskcomments" }, User: { name: "users" } },
}));
vi.mock("@carlonicora/nextjs-jsonapi/components", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@carlonicora/nextjs-jsonapi/components")>()),
  errorToast: mocks.errorToast,
}));
vi.mock(
  "@carlonicora/nextjs-jsonapi/contexts",
  () =>
    new Proxy(
      { SharedProvider: ({ children }: { children: ReactNode }) => children, then: undefined },
      { has: () => true },
    ),
);

const SCOPE = { key: "campaign", id: "c1" };

function Probe({ scope }: { scope: TaskScope }) {
  useTaskDeepLink({ scope });
  const { task, taskEditorShown, setTaskEditorShown } = useTaskContext();
  return (
    <>
      <div data-testid="probe" data-task={task?.id ?? ""} data-shown={String(taskEditorShown)} />
      <button data-testid="close" onClick={() => setTaskEditorShown(false)} />
    </>
  );
}

function renderProbe(scope: TaskScope = SCOPE) {
  return render(
    <TaskProvider scope={scope}>
      <Probe scope={scope} />
    </TaskProvider>,
  );
}

const taskOf = (campaignId: string) => ({
  id: "t1",
  relatedMany: (key: string) => (key === "campaign" ? [{ id: campaignId }] : []),
});

describe("useTaskDeepLink", () => {
  let initialAddress: string;

  beforeEach(() => {
    initialAddress = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    vi.stubGlobal(Symbol.for("nja-todos.config") as unknown as string, undefined);
    configureTodos({
      relationships: [
        {
          key: "campaign",
          module: () => ({ name: "campaigns" }) as any,
          cardinality: "one",
          required: true,
          immutable: true,
        },
      ],
    });
    mocks.findOne.mockReset();
    mocks.showError.mockReset();
    mocks.errorToast.mockReset();
  });

  // The address is shared by every test in the worker: put it back so nothing leaks.
  afterEach(() => {
    window.history.replaceState(null, "", initialAddress);
    vi.unstubAllGlobals();
  });

  it("opens the editor for ?task=<id> of this scope", async () => {
    window.history.replaceState(null, "", "/campaigns/c1/tasks?task=t1&tab=list");
    mocks.findOne.mockResolvedValue(taskOf("c1"));

    renderProbe();

    await waitFor(() => expect(screen.getByTestId("probe")).toHaveAttribute("data-shown", "true"));
    expect(mocks.findOne).toHaveBeenCalledWith({ id: "t1" });
    expect(screen.getByTestId("probe")).toHaveAttribute("data-task", "t1");
    expect(window.location.search).toContain("task=t1");
  });

  it("opens a task whose second linked order is the page's order", async () => {
    window.history.replaceState(null, "", "/orders/o1?task=t1");
    mocks.findOne.mockResolvedValue({
      id: "t1",
      related: (key: string) => (key === "order" ? { id: "o9" } : undefined),
      relatedMany: (key: string) => (key === "order" ? [{ id: "o9" }, { id: "o1" }] : []),
    });

    renderProbe({ key: "order", id: "o1" });

    await waitFor(() => expect(screen.getByTestId("probe")).toHaveAttribute("data-shown", "true"));
    expect(screen.getByTestId("probe")).toHaveAttribute("data-task", "t1");
    expect(mocks.showError).not.toHaveBeenCalled();
  });

  it("a task of another scope shows not found and removes the parameter", async () => {
    window.history.replaceState(null, "", "/campaigns/c1/tasks?task=t1&tab=list");
    mocks.findOne.mockResolvedValue(taskOf("c2"));

    renderProbe();

    await waitFor(() =>
      expect(mocks.showError).toHaveBeenCalledWith("task.messages.not_found", {
        description: "task.messages.not_found_description",
      }),
    );
    const search = new URLSearchParams(window.location.search);
    expect(search.get("task")).toBeNull();
    expect(search.get("tab")).toBe("list");
    expect(screen.getByTestId("probe")).toHaveAttribute("data-shown", "false");
  });

  it.each([404, 403, 400])("a task that is gone shows not found (status %i)", async (status) => {
    window.history.replaceState(null, "", "/campaigns/c1/tasks?task=t1&tab=list");
    mocks.findOne.mockRejectedValue(Object.assign(new Error(String(status)), { status }));

    renderProbe();

    await waitFor(() =>
      expect(mocks.showError).toHaveBeenCalledWith("task.messages.not_found", {
        description: "task.messages.not_found_description",
      }),
    );
    const search = new URLSearchParams(window.location.search);
    expect(search.get("task")).toBeNull();
    expect(search.get("tab")).toBe("list");
    expect(screen.getByTestId("probe")).toHaveAttribute("data-shown", "false");
    expect(screen.getByTestId("probe")).toHaveAttribute("data-task", "");
    expect(mocks.errorToast).not.toHaveBeenCalled();
  });

  it("another failure shows the load error and removes the parameter", async () => {
    window.history.replaceState(null, "", "/campaigns/c1/tasks?task=t1&tab=list");
    mocks.findOne.mockRejectedValue(Object.assign(new Error("500"), { status: 500 }));

    renderProbe();

    await waitFor(() =>
      expect(mocks.errorToast).toHaveBeenCalledWith(expect.objectContaining({ title: "task.errors.load" })),
    );
    expect(new URLSearchParams(window.location.search).get("task")).toBeNull();
    expect(screen.getByTestId("probe")).toHaveAttribute("data-shown", "false");
  });

  it("closing the editor removes ?task and keeps the rest", async () => {
    window.history.replaceState(null, "", "/campaigns/c1/tasks?task=t1&overdue=true#x");
    mocks.findOne.mockResolvedValue(taskOf("c1"));

    renderProbe();

    await waitFor(() => expect(screen.getByTestId("probe")).toHaveAttribute("data-shown", "true"));

    await act(async () => {
      fireEvent.click(screen.getByTestId("close"));
    });

    expect(window.location.search).toBe("?overdue=true");
    expect(window.location.hash).toBe("#x");
    expect(window.location.pathname).toBe("/campaigns/c1/tasks");
  });

  it("without the parameter nothing is fetched", async () => {
    window.history.replaceState(null, "", "/campaigns/c1/tasks");

    renderProbe();

    await act(async () => {});
    expect(mocks.findOne).not.toHaveBeenCalled();
  });
});
