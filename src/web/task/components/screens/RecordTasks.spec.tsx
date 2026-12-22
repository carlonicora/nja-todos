import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ findOne: vi.fn(), canRead: true }));

vi.mock("../../data/TaskService", () => ({ TaskService: { findOne: mocks.findOne } }));
vi.mock(
  "@carlonicora/nextjs-jsonapi/contexts",
  () =>
    new Proxy(
      {
        useCurrentUserContext: () => ({ currentUser: { id: "u1" }, hasPermissionToModule: () => mocks.canRead }),
        then: undefined,
      },
      { has: () => true },
    ),
);
// Modules.X throws "not registered" at render in tests (ModuleRegistry.get).
vi.mock("@carlonicora/nextjs-jsonapi/core", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@carlonicora/nextjs-jsonapi/core")>()),
  Modules: { Task: { name: "tasks" }, TaskComment: { name: "taskcomments" }, User: { name: "users" } },
}));
// The list and the board have their own specs; the container between them and the screen is the real one.
vi.mock("../lists/TasksList", () => ({
  TasksList: (props: { scope?: { key: string; id: string }; nameBadges?: unknown }) => (
    <div
      data-testid="tasks-list"
      data-scope={`${props.scope?.key}:${props.scope?.id}`}
      data-badges={String(!!props.nameBadges)}
    />
  ),
}));
vi.mock("../EisenhowerMatrixBoard", () => ({ EisenhowerMatrixBoardTab: () => <div data-testid="matrix" /> }));
vi.mock("../editors/TaskEditor", async () => {
  const { useTaskContext } = await import("../../contexts/TaskContext");
  return {
    TaskEditor: () => {
      const { task, taskEditorShown, scope } = useTaskContext();
      return (
        <div
          data-testid="task-editor"
          data-task={task?.id ?? ""}
          data-shown={String(taskEditorShown)}
          data-scope={`${scope?.key}:${scope?.id}`}
        />
      );
    },
  };
});

import { configureTodos } from "../../../config/todos.config";
import { RecordTasks } from "./RecordTasks";

const SCOPE = { key: "order", id: "o1" };

describe("RecordTasks", () => {
  let initialAddress: string;

  beforeEach(() => {
    initialAddress = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    vi.stubGlobal(Symbol.for("nja-todos.config") as unknown as string, undefined);
    configureTodos({ relationships: [] });
    mocks.findOne.mockReset();
    mocks.canRead = true;
  });

  // The address is shared by every test in the worker: put it back so nothing leaks.
  afterEach(() => {
    window.history.replaceState(null, "", initialAddress);
    vi.unstubAllGlobals();
  });

  it("renders the list, the deep link and the editor for its scope", async () => {
    window.history.replaceState(null, "", "/orders/o1?section=tasks&task=t1");
    mocks.findOne.mockResolvedValue({
      id: "t1",
      relatedMany: (key: string) => (key === "order" ? [{ id: "o1" }] : []),
    });

    render(<RecordTasks scope={SCOPE} nameBadges={() => null} />);

    expect(screen.getByTestId("task-list-embedded")).toContainElement(screen.getByTestId("tasks-list"));
    expect(screen.getByTestId("tasks-list")).toHaveAttribute("data-scope", "order:o1");
    expect(screen.getByTestId("tasks-list")).toHaveAttribute("data-badges", "true");
    expect(screen.getByTestId("task-editor")).toHaveAttribute("data-scope", "order:o1");
    await waitFor(() => expect(screen.getByTestId("task-editor")).toHaveAttribute("data-shown", "true"));
    expect(screen.getByTestId("task-editor")).toHaveAttribute("data-task", "t1");
    expect(mocks.findOne).toHaveBeenCalledWith({ id: "t1" });
  });

  it("renders nothing without Read on Tasks", () => {
    window.history.replaceState(null, "", "/orders/o1?section=tasks&task=t1");
    mocks.canRead = false;

    const { container } = render(<RecordTasks scope={SCOPE} />);

    expect(container).toBeEmptyDOMElement();
    expect(mocks.findOne).not.toHaveBeenCalled();
  });
});
