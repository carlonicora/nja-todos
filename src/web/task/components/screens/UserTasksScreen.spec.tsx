import { render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findOne: vi.fn(),
  currentUser: undefined as { id: string; name: string } | undefined,
}));

vi.mock("../../data/TaskService", () => ({ TaskService: { findOne: mocks.findOne } }));
vi.mock(
  "@carlonicora/nextjs-jsonapi/contexts",
  () =>
    new Proxy(
      {
        useCurrentUserContext: () => ({ currentUser: mocks.currentUser }),
        SharedProvider: ({ children }: { children: ReactNode }) => children,
        then: undefined,
      },
      { has: () => true },
    ),
);
vi.mock("../containers/TaskListContainer", () => ({
  TaskListContainer: (props: { user?: { id: string }; scope?: unknown }) => (
    <div data-testid="list-container" data-user={props.user?.id ?? ""} data-scoped={String(!!props.scope)} />
  ),
}));
vi.mock("../editors/TaskEditor", async () => {
  const { useTaskContext } = await import("../../contexts/TaskContext");
  return {
    TaskEditor: () => {
      const { task, taskEditorShown } = useTaskContext();
      return <div data-testid="task-editor" data-task={task?.id ?? ""} data-shown={String(taskEditorShown)} />;
    },
  };
});

import { configureTodos } from "../../../config/todos.config";
import { UserTasksScreen } from "./UserTasksScreen";

describe("UserTasksScreen", () => {
  let initialAddress: string;

  beforeEach(() => {
    initialAddress = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    vi.stubGlobal(Symbol.for("nja-todos.config") as unknown as string, undefined);
    configureTodos({ relationships: [] });
    mocks.findOne.mockReset();
    mocks.currentUser = { id: "u1", name: "Carlo" };
  });

  // The address is shared by every test in the worker: put it back so nothing leaks.
  afterEach(() => {
    window.history.replaceState(null, "", initialAddress);
    vi.unstubAllGlobals();
  });

  it("renders nothing without a current user", () => {
    mocks.currentUser = undefined;
    const { container } = render(<UserTasksScreen />);
    expect(container).toBeEmptyDOMElement();
  });

  it("renders the list of the current user, unscoped, and the editor", () => {
    render(<UserTasksScreen />);
    const list = screen.getByTestId("list-container");
    expect(list).toHaveAttribute("data-user", "u1");
    expect(list).toHaveAttribute("data-scoped", "false");
    expect(screen.getByTestId("task-editor")).toHaveAttribute("data-shown", "false");
  });

  it("opens the editor for ?task=<id>", async () => {
    window.history.replaceState(null, "", "/tasks?task=t1");
    mocks.findOne.mockResolvedValue({ id: "t1", related: () => undefined });

    render(<UserTasksScreen />);

    await waitFor(() => expect(screen.getByTestId("task-editor")).toHaveAttribute("data-shown", "true"));
    expect(screen.getByTestId("task-editor")).toHaveAttribute("data-task", "t1");
    expect(mocks.findOne).toHaveBeenCalledWith({ id: "t1" });
  });
});
