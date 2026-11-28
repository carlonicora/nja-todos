import { act, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Taken from vi.hoisted: the vi.mock factories below are hoisted above this file's statements.
const taskService = vi.hoisted(() => ({
  findMany: vi.fn(),
  findManyByUser: vi.fn(),
  findManyByRelated: vi.fn(),
}));

vi.mock("../../data/TaskService", () => ({ TaskService: taskService }));

// The context throws without a TaskProvider; the list only needs the refresh hook.
vi.mock("../../contexts/TaskContext", () => ({
  useRefreshOnTaskEditorClose: vi.fn(),
}));

// The table generator registers at module scope.
vi.mock("../../hooks/useTaskTableStructure", () => ({}));

// The filters have their own spec; here they only need to mount.
vi.mock("../filters/TaskListFilters", () => ({
  TaskListFilters: () => <div data-testid="task-list-filters" />,
}));
vi.mock("../forms/TaskCreateButton", () => ({ TaskCreateButton: () => <div /> }));

// Modules.X throws "not registered" at render in tests (ModuleRegistry.get).
vi.mock("@carlonicora/nextjs-jsonapi/core", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@carlonicora/nextjs-jsonapi/core")>();
  return {
    ...actual,
    Modules: { Task: { name: "tasks" } },
  };
});

// The table's own rendering is the library's concern; the list is wiring over it.
vi.mock("@carlonicora/nextjs-jsonapi/components", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@carlonicora/nextjs-jsonapi/components")>();
  return {
    ...actual,
    ContentListTable: ({ filters, fields }: any) => (
      <div data-testid="content-list-table" data-fields={fields.join(",")}>
        {filters}
      </div>
    ),
  };
});

import { configureTodos, type TodosWebRelationshipConfig } from "../../../config/todos.config";
import { TasksList } from "./TasksList";

const user = { id: "user-1" } as any;

const campaign: TodosWebRelationshipConfig = {
  key: "campaign",
  module: () => ({ name: "campaigns" }) as never,
  cardinality: "one",
};
const accounts: TodosWebRelationshipConfig = {
  key: "accounts",
  module: () => ({ name: "accounts" }) as never,
  cardinality: "many",
};

describe("TasksList", () => {
  let initialAddress: string;

  beforeEach(() => {
    initialAddress = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    for (const fn of Object.values(taskService)) {
      fn.mockReset();
      fn.mockResolvedValue([]);
    }
    configureTodos({ relationships: [campaign] });
  });

  // The address is shared by every test in the worker: put it back so nothing leaks.
  afterEach(() => {
    window.history.replaceState(null, "", initialAddress);
  });

  it("with overdue=true in the address the first request is already filtered", async () => {
    window.history.replaceState(null, "", "/tasks?overdue=true");

    render(<TasksList user={user} type="assigned" />);

    await waitFor(() => expect(taskService.findManyByUser).toHaveBeenCalled());
    // Give a second request the chance to happen before asserting there is only one.
    await act(async () => {});
    expect(taskService.findManyByUser).toHaveBeenCalledTimes(1);
    expect(taskService.findManyByUser).toHaveBeenCalledWith(
      expect.objectContaining({ userId: "user-1", completedFilter: "overdue" }),
    );
  });

  it("without the parameter it sends one unfiltered request", async () => {
    window.history.replaceState(null, "", "/tasks");

    render(<TasksList user={user} type="assigned" />);

    await waitFor(() => expect(taskService.findManyByUser).toHaveBeenCalled());
    await act(async () => {});
    expect(taskService.findManyByUser).toHaveBeenCalledTimes(1);
    expect(taskService.findManyByUser.mock.calls[0][0].completedFilter).toBeUndefined();
  });

  it("a scoped list loads through the relationship route, filtered by the address", async () => {
    window.history.replaceState(null, "", "/campaigns/c1/tasks?overdue=true");

    render(<TasksList scope={{ key: "campaign", id: "c1" }} />);

    await waitFor(() => expect(taskService.findManyByRelated).toHaveBeenCalled());
    await act(async () => {});
    expect(taskService.findManyByRelated).toHaveBeenCalledTimes(1);
    expect(taskService.findManyByRelated).toHaveBeenCalledWith(
      expect.objectContaining({ key: "campaign", id: "c1", completedFilter: "overdue" }),
    );
  });

  it("the links field is left out when the scope is the only relationship", () => {
    render(<TasksList scope={{ key: "campaign", id: "c1" }} />);

    expect(screen.getByTestId("content-list-table").getAttribute("data-fields")).toBe(
      "name,assignee,priority,dueDate,owner",
    );
  });

  it("the links field stays when another relationship exists", () => {
    configureTodos({ relationships: [campaign, accounts] });

    render(<TasksList scope={{ key: "campaign", id: "c1" }} />);

    expect(screen.getByTestId("content-list-table").getAttribute("data-fields")).toBe(
      "name,assignee,priority,dueDate,relationships,owner",
    );
  });
});
