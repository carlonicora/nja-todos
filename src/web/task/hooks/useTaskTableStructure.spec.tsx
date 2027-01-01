import { cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Hoisted so the vi.mock factories below can reach them (vi.mock is lifted above
// const declarations; a plain const would hit the temporal dead zone).
const mocks = vi.hoisted(() => ({
  toggleComplete: vi.fn(),
  patch: vi.fn(),
  changeAssignee: vi.fn(),
  clearAssignee: vi.fn(),
  findOne: vi.fn(),
  errorToast: vi.fn(),
  hasPermission: vi.fn(() => true),
  setTaskId: vi.fn(),
  setRefreshed: vi.fn(),
  refresh: vi.fn(),
  registerTableGenerator: vi.fn(),
  format: vi.fn(),
  pickerValue: vi.fn(),
}));

vi.mock("../data/TaskService", () => ({
  TaskService: {
    toggleComplete: mocks.toggleComplete,
    patch: mocks.patch,
    changeAssignee: mocks.changeAssignee,
    clearAssignee: mocks.clearAssignee,
    findOne: mocks.findOne,
  },
}));

// The context throws without a TaskProvider; the hook only needs its setter.
vi.mock("../contexts/TaskContext", () => ({ useTaskContext: () => ({ setTaskId: mocks.setTaskId }) }));

vi.mock("../components/EisenhowerIcon", () => ({ EisenhowerIcon: () => <span data-testid="eisenhower-icon" /> }));

// The `/client` barrel is large; the Proxy answers `has` for every export so an
// undeclared import fails on use instead of on a made-up stub value.
vi.mock(
  "@carlonicora/nextjs-jsonapi/client",
  () =>
    new Proxy(
      {
        usePageUrlGenerator: () => () => "/x",
        registerTableGenerator: mocks.registerTableGenerator,
        then: undefined,
      },
      { has: () => true },
    ),
);

vi.mock(
  "@carlonicora/nextjs-jsonapi/contexts",
  () =>
    new Proxy(
      {
        useCurrentUserContext: () => ({ currentUser: { id: "u1" }, hasPermissionToModule: mocks.hasPermission }),
        useDateFormatter: () => ({ format: mocks.format }),
        useMountedNow: () => new Date(2026, 10, 27, 12, 0),
        then: undefined,
      },
      { has: () => true },
    ),
);

vi.mock("@carlonicora/nextjs-jsonapi/components", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@carlonicora/nextjs-jsonapi/components")>();
  return {
    ...actual,
    errorToast: mocks.errorToast,
    // Records the day the picker is opened on; renders its trigger only.
    DatePickerPopover: (props: { value?: Date; children: React.ReactNode }) => {
      mocks.pickerValue(props.value);
      return <>{props.children}</>;
    },
    // Renders its trigger and one user to pick.
    UserSearchPopover: (props: { onSelect: (userId: string) => void; children: React.ReactNode }) => (
      <>
        {props.children}
        <button type="button" data-testid="pick-user" onClick={() => props.onSelect("u9")} />
      </>
    ),
  };
});

// Modules.X throws "not registered" at render in tests (ModuleRegistry.get).
vi.mock("@carlonicora/nextjs-jsonapi/core", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@carlonicora/nextjs-jsonapi/core")>();
  return {
    ...actual,
    Modules: {
      Task: { name: "tasks" },
      TaskComment: { name: "taskcomments" },
      User: { name: "users" },
    },
  };
});

import { TASK_ENDPOINT } from "../../../shared/todos.endpoints";
import { configureTodos, type TodosWebRelationshipConfig } from "../../config/todos.config";
import { TaskFields } from "../data/TaskFields";
import { useTaskTableStructure } from "./useTaskTableStructure";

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

function makeTask(overrides: Record<string, unknown> = {}) {
  return {
    id: "t1",
    name: "Print handouts",
    completed: false,
    priority: undefined,
    dueDate: undefined,
    assignee: undefined,
    creator: undefined,
    related: () => undefined,
    relatedMany: () => [],
    ...overrides,
  } as never;
}

function renderCell(field: TaskFields, task: never, context?: Record<string, unknown>) {
  const { result } = renderHook(() =>
    useTaskTableStructure({
      data: [task],
      fields: [field],
      dataRetriever: { setRefreshedElement: mocks.setRefreshed, refresh: mocks.refresh } as never,
      context,
    }),
  );
  const column = result.current.columns.find((c) => c.id === field) as { cell: (props: unknown) => React.ReactNode };
  render(<>{column.cell({ row: { original: { jsonApiData: task } } })}</>);
}

// Read before the beforeEach reset: the module registers once, when it is imported.
const registration = [...mocks.registerTableGenerator.mock.calls];

beforeEach(() => {
  for (const fn of Object.values(mocks)) fn.mockReset();
  mocks.hasPermission.mockReturnValue(true);
  // The local calendar day the formatter is given, as YYYY-MM-DD.
  mocks.format.mockImplementation(
    (d: Date) =>
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`,
  );
});

describe("useTaskTableStructure", () => {
  beforeEach(() => {
    configureTodos({ relationships: [campaign] });
  });

  it("the name cell shows the name, the row test id and the tick when the user can edit", () => {
    renderCell(TaskFields.name, makeTask());

    expect(screen.getByText("Print handouts")).toBeInTheDocument();
    expect(screen.getByTestId("task-row-t1")).toBeInTheDocument();
    expect(screen.getByTestId("task-toggle-complete")).toBeInTheDocument();
  });

  it("clicking the row opens the task by id, so the editor reads it fresh (GET tasks/:id)", () => {
    renderCell(TaskFields.name, makeTask());

    fireEvent.click(screen.getByTestId("task-row-t1"));

    expect(mocks.setTaskId).toHaveBeenCalledWith("t1");
  });

  it("the name is what a tap on a phone row opens", () => {
    renderCell(TaskFields.name, makeTask());

    expect(screen.getByTestId("task-row-t1").hasAttribute("data-phone-tap")).toBe(true);
  });

  it("clicking the area around the tick completes the task and does not open it", async () => {
    mocks.toggleComplete.mockResolvedValue(undefined);
    renderCell(TaskFields.name, makeTask());

    fireEvent.click(screen.getByTestId("task-toggle-complete").parentElement as HTMLElement);

    expect(mocks.toggleComplete).toHaveBeenCalledWith({ taskId: "t1", completed: true });
    expect(mocks.setTaskId).not.toHaveBeenCalled();
    await waitFor(() => expect(mocks.refresh).toHaveBeenCalledTimes(1));
  });

  it("the clear-assignee button is always visible and 44 px on phones", () => {
    renderCell(TaskFields.assignee, makeTask({ assignee: { id: "u2", name: "Ada" } }));

    const classes = screen.getByTestId("task-row-assignee-clear").className.split(" ");
    expect(classes).toEqual(expect.arrayContaining(["max-md:opacity-100", "max-md:size-[44px]"]));
  });

  it("read-only: no tick", () => {
    mocks.hasPermission.mockReturnValue(false);

    renderCell(TaskFields.name, makeTask());

    expect(screen.queryByTestId("task-toggle-complete")).not.toBeInTheDocument();
    expect(screen.getByText("Print handouts")).toBeInTheDocument();
  });

  it("the quadrant icon shows on open tasks only", () => {
    renderCell(TaskFields.name, makeTask());
    expect(screen.getByTestId("eisenhower-icon")).toBeInTheDocument();
    cleanup();

    renderCell(TaskFields.name, makeTask({ completed: true }));
    expect(screen.queryByTestId("eisenhower-icon")).not.toBeInTheDocument();
  });

  it("the name column keeps its width and wraps", () => {
    const { result } = renderHook(() => useTaskTableStructure({ data: [], fields: [TaskFields.name] }));

    expect(result.current.columns[0].meta).toEqual({ className: "w-96 list-cell-wrap" });
  });

  it("the links column is omitted when the scope is the only relationship", () => {
    const { result } = renderHook(() =>
      useTaskTableStructure({
        data: [],
        fields: [TaskFields.name, TaskFields.relationships],
        context: { scope: { key: "campaign", id: "c1" } },
      }),
    );

    expect(result.current.columns.map((c) => c.id)).toEqual(["name"]);
  });

  it("clearing the assignee in the row saves and updates the row", async () => {
    const updated = makeTask({ assignee: undefined });
    mocks.clearAssignee.mockResolvedValue(undefined);
    mocks.findOne.mockResolvedValue(updated);

    renderCell(TaskFields.assignee, makeTask({ assignee: { id: "u2", name: "Ada" } }));
    fireEvent.click(screen.getByTestId("task-row-assignee-clear"));

    await waitFor(() => expect(mocks.setRefreshed).toHaveBeenCalledWith(updated));
    expect(mocks.clearAssignee).toHaveBeenCalledWith({ taskId: "t1" });
  });

  it("reloads the list when a row or card save returns undefined", async () => {
    mocks.toggleComplete.mockResolvedValue(undefined);
    mocks.changeAssignee.mockResolvedValue(undefined);

    renderCell(TaskFields.assignee, makeTask());
    fireEvent.click(screen.getByTestId("pick-user"));

    await waitFor(() => expect(mocks.refresh).toHaveBeenCalledTimes(1));
    expect(mocks.changeAssignee).toHaveBeenCalledWith({ taskId: "t1", assigneeId: "u9" });
    cleanup();

    renderCell(TaskFields.name, makeTask());
    fireEvent.click(screen.getByTestId("task-toggle-complete"));

    await waitFor(() => expect(mocks.refresh).toHaveBeenCalledTimes(2));
    expect(mocks.setRefreshed).not.toHaveBeenCalled();
    expect(mocks.errorToast).not.toHaveBeenCalled();
  });

  it.each([404, 403])(
    "clearing the assignee ends the user's access (%i): the list reloads, no toast",
    async (status) => {
      mocks.clearAssignee.mockResolvedValue(undefined);
      mocks.findOne.mockRejectedValue({ status });

      renderCell(TaskFields.assignee, makeTask({ assignee: { id: "u1", name: "Ada" } }));
      fireEvent.click(screen.getByTestId("task-row-assignee-clear"));

      await waitFor(() => expect(mocks.refresh).toHaveBeenCalledTimes(1));
      expect(mocks.setRefreshed).not.toHaveBeenCalled();
      expect(mocks.errorToast).not.toHaveBeenCalled();
    },
  );

  it("a failed row save shows the error toast and keeps the saved value", async () => {
    mocks.clearAssignee.mockRejectedValue({ status: 500 });

    renderCell(TaskFields.assignee, makeTask({ assignee: { id: "u2", name: "Ada" } }));
    fireEvent.click(screen.getByTestId("task-row-assignee-clear"));

    await waitFor(() =>
      expect(mocks.errorToast).toHaveBeenCalledWith(expect.objectContaining({ title: "task.errors.save" })),
    );
    expect(mocks.setRefreshed).not.toHaveBeenCalled();
    expect(mocks.refresh).not.toHaveBeenCalled();
  });

  it("registers the table generator under the task endpoint", () => {
    expect(registration).toEqual([[TASK_ENDPOINT, useTaskTableStructure]]);
  });

  it("checks Update on the row's task itself, like the editor", () => {
    const task = makeTask();
    renderCell(TaskFields.name, task);

    expect(mocks.hasPermission).toHaveBeenCalledWith(
      expect.objectContaining({ module: { name: "tasks" }, action: "update", data: task }),
    );
  });

  it("an editable cell keeps its state when the table renders again (no remount)", () => {
    const task = makeTask({ assignee: { id: "u2", name: "Ada" } });
    function Host() {
      const structure = useTaskTableStructure({ data: [task], fields: [TaskFields.assignee] });
      const column = structure.columns.find((c) => c.id === TaskFields.assignee) as {
        cell: (props: unknown) => React.ReactNode;
      };
      return <>{column.cell({ row: { original: { jsonApiData: task } } })}</>;
    }

    const { rerender } = render(<Host />);
    fireEvent.mouseEnter(screen.getByTestId("task-row-assignee-t1"));
    expect(screen.getByTestId("task-row-assignee-chevron-t1").getAttribute("class")).toContain("opacity-100");

    rerender(<Host />);

    expect(screen.getByTestId("task-row-assignee-chevron-t1").getAttribute("class")).toContain("opacity-100");
  });

  it.each([403, 400])("a row save answered %i is an ordinary save error: toast, no refresh", async (status) => {
    mocks.clearAssignee.mockRejectedValue({ status });

    renderCell(TaskFields.assignee, makeTask({ assignee: { id: "u2", name: "Ada" } }));
    fireEvent.click(screen.getByTestId("task-row-assignee-clear"));

    await waitFor(() =>
      expect(mocks.errorToast).toHaveBeenCalledWith(expect.objectContaining({ title: "task.errors.save" })),
    );
    expect(mocks.refresh).not.toHaveBeenCalled();
    expect(mocks.setRefreshed).not.toHaveBeenCalled();
  });

  // Run under the default zone and under TZ=America/New_York: the model's due date is UTC midnight.
  it("the due date cell shows the due date's own calendar day, west of UTC too", () => {
    mocks.hasPermission.mockReturnValue(false);

    renderCell(TaskFields.dueDate, makeTask({ dueDate: new Date("2026-11-27") }));

    // Due today (useMountedNow is 27 Nov, local noon): not overdue, so not red.
    expect(screen.getByText("2026-11-27").getAttribute("class")).not.toContain("text-destructive");
  });

  it("the due date picker opens on the due date's own calendar day, at local midnight", () => {
    renderCell(TaskFields.dueDate, makeTask({ dueDate: new Date("2026-11-27") }));

    const value = mocks.pickerValue.mock.calls[0][0] as Date;
    expect([value.getFullYear(), value.getMonth(), value.getDate(), value.getHours()]).toEqual([2026, 10, 27, 0]);
    expect(screen.getByText("2026-11-27")).toBeInTheDocument();
  });

  it("the name cell renders the app's extra badges after the name", () => {
    const task = makeTask();
    const nameBadges = vi.fn(() => <span data-testid="extra-badge">3</span>);

    renderCell(TaskFields.name, task, { nameBadges });

    expect(nameBadges).toHaveBeenCalledWith(task);
    const name = screen.getByText("Print handouts");
    expect(name.compareDocumentPosition(screen.getByTestId("extra-badge")) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
  });

  it("the name cell has no extra badges without nameBadges", () => {
    renderCell(TaskFields.name, makeTask());

    expect(screen.queryByTestId("extra-badge")).not.toBeInTheDocument();
  });

  it("a row save on a task that is gone refreshes the list", async () => {
    mocks.clearAssignee.mockRejectedValue({ status: 404 });

    renderCell(TaskFields.assignee, makeTask({ assignee: { id: "u2", name: "Ada" } }));
    fireEvent.click(screen.getByTestId("task-row-assignee-clear"));

    await waitFor(() => expect(mocks.refresh).toHaveBeenCalledTimes(1));
  });
});

describe("useTaskTableStructure links", () => {
  beforeEach(() => {
    configureTodos({ relationships: [campaign, accounts] });
  });

  it("the links column lists links other than the scope", () => {
    const context = { scope: { key: "campaign", id: "c1" } };
    const task = makeTask({
      relatedMany: (key: string) =>
        key === "accounts" ? [{ id: "a1", name: "Acme" }] : key === "campaign" ? [{ id: "c1", name: "Eclipse" }] : [],
    });

    const { result } = renderHook(() =>
      useTaskTableStructure({ data: [], fields: [TaskFields.name, TaskFields.relationships], context }),
    );
    expect(result.current.columns.map((c) => c.id)).toContain("relationships");

    renderCell(TaskFields.relationships, task, context);

    expect(screen.getByText("Acme")).toBeInTheDocument();
    expect(screen.queryByText("Eclipse")).not.toBeInTheDocument();
  });
});

describe("useTaskTableStructure link labels", () => {
  it("shows a linked record by its configured label", () => {
    configureTodos({
      relationships: [{ ...accounts, label: (entity) => `Order ${(entity as unknown as { number: string }).number}` }],
    });

    renderCell(
      TaskFields.relationships,
      makeTask({ relatedMany: (key: string) => (key === "accounts" ? [{ id: "a1", number: "42" }] : []) }),
    );

    expect(screen.getByText("Order 42")).toBeInTheDocument();
  });
});

describe("useTaskTableStructure sorting", () => {
  beforeEach(() => {
    configureTodos({ relationships: [campaign, accounts] });
  });

  type Column = { id?: string; enableSorting?: boolean };
  const columns = (): Column[] =>
    renderHook(() => useTaskTableStructure({ data: [], fields: Object.values(TaskFields) })).result.current
      .columns as Column[];

  it("opts in exactly the row's sortable columns", () => {
    const sortable = columns()
      .filter((column) => column.enableSorting === true)
      .map((column) => column.id);

    expect(sortable.sort()).toEqual(["dueDate", "name", "priority"]);
  });

  it("leaves every other column explicitly unsortable", () => {
    expect(
      columns()
        .filter((column) => column.enableSorting !== true)
        .every((column) => column.enableSorting === false),
    ).toBe(true);
  });
});
