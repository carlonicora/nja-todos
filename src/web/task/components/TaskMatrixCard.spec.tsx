import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  toggleComplete: vi.fn(),
  errorToast: vi.fn(),
  hasPermission: vi.fn(() => true),
  setTaskId: vi.fn(),
  setRefreshed: vi.fn(),
  refresh: vi.fn(),
  format: vi.fn(),
}));

vi.mock("../data/TaskService", () => ({ TaskService: { toggleComplete: mocks.toggleComplete } }));

// The context throws without a TaskProvider; the card only needs its setter.
vi.mock("../contexts/TaskContext", () => ({ useTaskContext: () => ({ setTaskId: mocks.setTaskId }) }));

vi.mock(
  "@carlonicora/nextjs-jsonapi/client",
  () => new Proxy({ usePageUrlGenerator: () => () => "/x", then: undefined }, { has: () => true }),
);

vi.mock(
  "@carlonicora/nextjs-jsonapi/contexts",
  () =>
    new Proxy(
      {
        useCurrentUserContext: () => ({ currentUser: { id: "u1" }, hasPermissionToModule: mocks.hasPermission }),
        useDateFormatter: () => ({ format: mocks.format }),
        useMountedNow: () => undefined,
        then: undefined,
      },
      { has: () => true },
    ),
);

vi.mock("@carlonicora/nextjs-jsonapi/components", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@carlonicora/nextjs-jsonapi/components")>()),
  errorToast: mocks.errorToast,
}));

// Modules.X throws "not registered" at render in tests (ModuleRegistry.get).
vi.mock("@carlonicora/nextjs-jsonapi/core", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@carlonicora/nextjs-jsonapi/core")>()),
  Modules: { Task: { name: "tasks" }, TaskComment: { name: "taskcomments" }, User: { name: "users" } },
}));

import { configureTodos, type TodosWebRelationshipConfig } from "../../config/todos.config";
import { TaskMatrixCard } from "./TaskMatrixCard";

const accounts: TodosWebRelationshipConfig = {
  key: "accounts",
  module: () => ({ name: "accounts" }) as never,
  cardinality: "many",
};

function makeTask(overrides: Record<string, unknown> = {}) {
  return {
    id: "t1",
    name: "Print handouts",
    completed: false,
    priority: undefined,
    dueDate: undefined,
    related: () => undefined,
    relatedMany: (key: string) => (key === "accounts" ? [{ id: "a1", name: "Acme" }] : []),
    ...overrides,
  } as never;
}

describe("TaskMatrixCard", () => {
  beforeEach(() => {
    for (const fn of Object.values(mocks)) fn.mockReset();
    mocks.hasPermission.mockReturnValue(true);
    configureTodos({ relationships: [accounts] });
  });

  it("checks Update on the card's task itself, like the editor", () => {
    const task = makeTask();
    render(<TaskMatrixCard task={task} />);

    expect(mocks.hasPermission).toHaveBeenCalledWith(
      expect.objectContaining({ module: { name: "tasks" }, action: "update", data: task }),
    );
    expect(screen.getByTestId("task-matrix-toggle-complete")).toBeInTheDocument();
  });

  it("without Update on the task there is no tick", () => {
    mocks.hasPermission.mockReturnValue(false);
    render(<TaskMatrixCard task={makeTask()} />);

    expect(screen.queryByTestId("task-matrix-toggle-complete")).not.toBeInTheDocument();
  });

  it("shows each linked record by its name", () => {
    render(<TaskMatrixCard task={makeTask()} />);

    expect(screen.getByText("Acme")).toBeInTheDocument();
  });

  it("shows a linked record by its configured label", () => {
    configureTodos({
      relationships: [{ ...accounts, label: (entity) => `Order ${(entity as unknown as { number: string }).number}` }],
    });
    render(
      <TaskMatrixCard
        task={makeTask({ relatedMany: (key: string) => (key === "accounts" ? [{ id: "a1", number: "42" }] : []) })}
      />,
    );

    expect(screen.getByText("Order 42")).toBeInTheDocument();
  });

  it("reloads the list when a row or card save returns undefined", async () => {
    mocks.toggleComplete.mockResolvedValue(undefined);
    render(
      <TaskMatrixCard
        task={makeTask()}
        dataRetriever={{ setRefreshedElement: mocks.setRefreshed, refresh: mocks.refresh } as never}
      />,
    );

    fireEvent.click(screen.getByTestId("task-matrix-toggle-complete"));

    await waitFor(() => expect(mocks.refresh).toHaveBeenCalledTimes(1));
    expect(mocks.setRefreshed).not.toHaveBeenCalled();
    expect(mocks.errorToast).not.toHaveBeenCalled();
  });

  it.each([403, 400])("a toggle answered %i is an ordinary save error: toast, no refresh", async (status) => {
    mocks.toggleComplete.mockRejectedValue({ status });
    render(
      <TaskMatrixCard
        task={makeTask()}
        dataRetriever={{ setRefreshedElement: mocks.setRefreshed, refresh: mocks.refresh } as never}
      />,
    );

    fireEvent.click(screen.getByTestId("task-matrix-toggle-complete"));

    await waitFor(() =>
      expect(mocks.errorToast).toHaveBeenCalledWith(expect.objectContaining({ title: "task.errors.save" })),
    );
    expect(mocks.refresh).not.toHaveBeenCalled();
  });

  it("a toggle on a task that is gone (404) refreshes the board", async () => {
    mocks.toggleComplete.mockRejectedValue({ status: 404 });
    render(
      <TaskMatrixCard
        task={makeTask()}
        dataRetriever={{ setRefreshedElement: mocks.setRefreshed, refresh: mocks.refresh } as never}
      />,
    );

    fireEvent.click(screen.getByTestId("task-matrix-toggle-complete"));

    await waitFor(() => expect(mocks.refresh).toHaveBeenCalledTimes(1));
  });

  // Run under the default zone and under TZ=America/New_York: the model's due date is UTC midnight.
  it("shows the due date's own calendar day, west of UTC too", () => {
    mocks.format.mockImplementation(
      (d: Date) =>
        `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`,
    );
    render(<TaskMatrixCard task={makeTask({ dueDate: new Date("2026-11-27") })} />);

    expect(screen.getByText("2026-11-27")).toBeInTheDocument();
  });
});
