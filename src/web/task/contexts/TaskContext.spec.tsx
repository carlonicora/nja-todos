import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { configureTodos } from "../../config/todos.config";
import { TaskProvider, useTaskContext } from "./TaskContext";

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
      {
        SharedProvider: ({ children }: { children: ReactNode }) => <div data-testid="shared-provider">{children}</div>,
        then: undefined,
      },
      { has: () => true },
    ),
);

const freshTask = { id: "t1", name: "Fresh from the API" } as any;
const otherTask = { id: "t2", name: "Another task" } as any;

function Probe() {
  const { task, taskEditorShown, setTaskId, setCurrentTask, showTask, setTaskEditorShown } = useTaskContext();
  return (
    <>
      <div data-testid="probe" data-task={task?.name ?? ""} data-shown={String(taskEditorShown)} />
      <button data-testid="open-id" onClick={() => setTaskId("t1")} />
      <button data-testid="show-other" onClick={() => showTask(otherTask)} />
      <button data-testid="update" onClick={() => setCurrentTask({ ...freshTask, name: "Saved" })} />
      <button data-testid="close" onClick={() => setTaskEditorShown(false)} />
    </>
  );
}

const probe = () => screen.getByTestId("probe");

describe("TaskContext", () => {
  beforeEach(() => {
    vi.stubGlobal(Symbol.for("nja-todos.config") as unknown as string, undefined);
    configureTodos({ relationships: [] });
    Object.values(mocks).forEach((mock) => mock.mockReset());
    render(
      <TaskProvider>
        <Probe />
      </TaskProvider>,
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("opening by id reads the task (GET tasks/:id) and shows the fresh copy", async () => {
    mocks.findOne.mockResolvedValue(freshTask);

    fireEvent.click(screen.getByTestId("open-id"));

    await waitFor(() => expect(probe()).toHaveAttribute("data-shown", "true"));
    expect(mocks.findOne).toHaveBeenCalledWith({ id: "t1" });
    expect(probe()).toHaveAttribute("data-task", "Fresh from the API");
  });

  it.each([400, 403, 404])("a %s on open shows not found and leaves the editor closed", async (status) => {
    mocks.findOne.mockRejectedValue({ status });

    await act(async () => {
      fireEvent.click(screen.getByTestId("open-id"));
    });

    expect(mocks.showError).toHaveBeenCalledWith("task.messages.not_found", expect.anything());
    expect(mocks.errorToast).not.toHaveBeenCalled();
    expect(probe()).toHaveAttribute("data-shown", "false");
  });

  it("any other failure on open shows the load error and leaves the editor closed", async () => {
    mocks.findOne.mockRejectedValue({ status: 500 });

    await act(async () => {
      fireEvent.click(screen.getByTestId("open-id"));
    });

    expect(mocks.errorToast).toHaveBeenCalledWith(expect.objectContaining({ title: "task.errors.load" }));
    expect(mocks.showError).not.toHaveBeenCalled();
    expect(probe()).toHaveAttribute("data-shown", "false");
  });

  it("updating the current task after a save never reopens a closed editor", async () => {
    mocks.findOne.mockResolvedValue(freshTask);
    fireEvent.click(screen.getByTestId("open-id"));
    await waitFor(() => expect(probe()).toHaveAttribute("data-shown", "true"));

    fireEvent.click(screen.getByTestId("close"));
    fireEvent.click(screen.getByTestId("update"));

    expect(probe()).toHaveAttribute("data-shown", "false");
    expect(probe()).toHaveAttribute("data-task", "Saved");
  });

  it("a save of a task that is no longer the current one is ignored", () => {
    fireEvent.click(screen.getByTestId("show-other"));
    fireEvent.click(screen.getByTestId("update"));

    expect(probe()).toHaveAttribute("data-task", "Another task");
    expect(probe()).toHaveAttribute("data-shown", "true");
  });
});

describe("TaskProvider breadcrumb and title", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const mount = (scope?: { key: string; id: string }) => {
    vi.stubGlobal(Symbol.for("nja-todos.config") as unknown as string, undefined);
    configureTodos({ relationships: [], pageUrl: "/tasks" });
    render(
      <TaskProvider scope={scope}>
        <Probe />
      </TaskProvider>,
    );
  };

  it("an unscoped page (the module page) sets the Tasks breadcrumb and title", () => {
    mount();
    expect(screen.getByTestId("shared-provider")).toBeInTheDocument();
  });

  it("a page scoped to one record keeps that record page's breadcrumb and title", () => {
    mount({ key: "project", id: "p1" });
    expect(screen.queryByTestId("shared-provider")).toBeNull();
  });
});
