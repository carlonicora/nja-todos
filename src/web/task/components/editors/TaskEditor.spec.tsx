import { configureI18n } from "@carlonicora/nextjs-jsonapi";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { type ReactNode, useEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { configureTodos, type TodosWebConfig } from "../../../config/todos.config";
import { configureTodosUi } from "../../../config/todos.ui.config";
import { TaskProvider, useTaskContext } from "../../contexts/TaskContext";
import { TaskEditor } from "./TaskEditor";

const mocks = vi.hoisted(() => ({
  patch: vi.fn(),
  toggleComplete: vi.fn(),
  changeAssignee: vi.fn(),
  clearAssignee: vi.fn(),
  findOne: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  delete: vi.fn(),
  findComments: vi.fn(),
  hasPermission: vi.fn(),
  errorToast: vi.fn(),
}));

vi.mock("../../data/TaskService", () => ({
  TaskService: {
    patch: mocks.patch,
    toggleComplete: mocks.toggleComplete,
    changeAssignee: mocks.changeAssignee,
    clearAssignee: mocks.clearAssignee,
    findOne: mocks.findOne,
    create: mocks.create,
    update: mocks.update,
    delete: mocks.delete,
  },
}));
vi.mock("../../../taskcomment/data/TaskCommentService", () => ({
  TaskCommentService: { findMany: mocks.findComments, create: vi.fn(), update: vi.fn(), delete: vi.fn() },
}));
vi.mock(
  "@carlonicora/nextjs-jsonapi/contexts",
  () =>
    new Proxy(
      {
        useCurrentUserContext: () => ({
          currentUser: { id: "u1", name: "Carlo" },
          hasPermissionToModule: mocks.hasPermission,
        }),
        SharedProvider: ({ children }: { children: ReactNode }) => children,
        useDateFormatter: () => ({ format: () => "28 Nov 2026", relative: () => "now" }),
        useMountedNow: () => new Date(),
        then: undefined,
      },
      { has: () => true },
    ),
);
vi.mock("@carlonicora/nextjs-jsonapi/components", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@carlonicora/nextjs-jsonapi/components")>()),
  BlockNoteEditorContainer: (p: any) => (
    <div
      data-testid={`blocknote-${p.type}`}
      data-editable={String(!!p.onChange)}
      onClick={() => p.onChange?.([{ type: "paragraph", content: "Bring snacks" }], false)}
    />
  ),
  UserSelector: () => <div data-testid="user-selector-stub" />,
  errorToast: mocks.errorToast,
}));
vi.mock("@carlonicora/nextjs-jsonapi/core", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@carlonicora/nextjs-jsonapi/core")>()),
  Modules: { Task: { name: "tasks" }, TaskComment: { name: "taskcomments" }, User: { name: "users" } },
}));

const campaign = {
  key: "campaign",
  module: () => ({ name: "campaigns" }) as any,
  cardinality: "one" as const,
  required: true,
  immutable: true,
};

const task: any = {
  id: "t1",
  name: "Print handouts",
  completed: false,
  priority: undefined,
  dueDate: undefined,
  content: [],
  assignee: undefined,
  creator: undefined,
  related: () => ({ id: "c1", name: "Eclipse" }),
  relatedMany: () => [],
};

function Opener({ task }: { task: any }) {
  const { showTask, setNewTask } = useTaskContext();
  useEffect(() => {
    showTask(task);
  }, []);
  return (
    <>
      <button data-testid="reopen" onClick={() => showTask(task)} />
      <button data-testid="open-new" onClick={() => setNewTask()} />
    </>
  );
}

function configure(overrides: Partial<TodosWebConfig> = {}) {
  configureTodos({
    relationships: [campaign],
    taskPath: (t) => `/campaigns/c1/tasks?task=${t.id}`,
    ...overrides,
  });
}

function renderEditor(edited: any = task) {
  return render(
    <TaskProvider scope={{ key: "campaign", id: "c1" }}>
      <Opener task={edited} />
      <TaskEditor />
    </TaskProvider>,
  );
}

describe("TaskEditor", () => {
  beforeEach(() => {
    vi.stubGlobal(Symbol.for("nja-todos.config") as unknown as string, undefined);
    vi.stubGlobal(Symbol.for("nja-todos.ui") as unknown as string, undefined);
    configure();
    // The library's CommonDeleter needs a router: the app configures it at startup.
    configureI18n({
      useRouter: () => ({
        push: vi.fn(),
        replace: vi.fn(),
        back: vi.fn(),
        forward: vi.fn(),
        refresh: vi.fn(),
        prefetch: vi.fn(),
      }),
      useTranslations: () => (key: string) => key,
      Link: ({ children }: { children: ReactNode }) => <>{children}</>,
      usePathname: () => "/",
      getLocale: async () => "en",
    });
    Object.values(mocks).forEach((mock) => mock.mockReset());
    mocks.findComments.mockResolvedValue([]);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("read-only: fields disabled, no complete and no delete, notes not editable", async () => {
    mocks.hasPermission.mockReturnValue(false);
    renderEditor();

    expect(await screen.findByTestId("task-editor")).toBeInTheDocument();
    expect(screen.getByTestId("task-editor-fields")).toHaveAttribute("disabled");
    expect(screen.queryByTestId("task-editor-complete")).toBeNull();
    expect(screen.queryByTestId("task-editor-delete")).toBeNull();
    expect(screen.getByTestId("blocknote-task")).toHaveAttribute("data-editable", "false");
    expect(screen.getByText("task.read_only")).toBeInTheDocument();
    expect(screen.getByTestId("task-editor-copy-link")).toBeInTheDocument();
  });

  it("with write permission: complete and delete shown, notes editable", async () => {
    mocks.hasPermission.mockReturnValue(true);
    renderEditor();

    expect(await screen.findByTestId("task-editor")).toBeInTheDocument();
    expect(screen.getByTestId("task-editor-complete")).toBeInTheDocument();
    expect(screen.getByTestId("task-editor-delete")).toBeInTheDocument();
    expect(screen.getByTestId("blocknote-task")).toHaveAttribute("data-editable", "true");
    expect(screen.getByTestId("task-editor-fields")).not.toHaveAttribute("disabled");
    expect(screen.queryByText("task.read_only")).toBeNull();
  });

  it("copy link is hidden without taskPath", async () => {
    configure({ taskPath: undefined });
    mocks.hasPermission.mockReturnValue(true);
    renderEditor();

    expect(await screen.findByTestId("task-editor")).toBeInTheDocument();
    expect(screen.queryByTestId("task-editor-copy-link")).toBeNull();
  });

  it("copy link is hidden when taskPath has no path for the task", async () => {
    configure({ taskPath: () => undefined });
    mocks.hasPermission.mockReturnValue(true);
    renderEditor();

    expect(await screen.findByTestId("task-editor")).toBeInTheDocument();
    expect(screen.queryByTestId("task-editor-copy-link")).toBeNull();
  });

  it("checks Update on the edited task itself", async () => {
    mocks.hasPermission.mockReturnValue(true);
    renderEditor();

    expect(await screen.findByTestId("task-editor")).toBeInTheDocument();
    expect(mocks.hasPermission).toHaveBeenCalledWith(
      expect.objectContaining({ module: { name: "tasks" }, action: "update", data: task }),
    );
  });

  it("the notes label and editor sit in one form field", async () => {
    mocks.hasPermission.mockReturnValue(true);
    renderEditor();

    const notes = await screen.findByTestId("task-editor-notes");
    const field = notes.closest('[data-slot="field"]') as HTMLElement;
    expect(field).not.toBeNull();
    expect(field.querySelector('[data-slot="field-label"]')?.textContent).toBe("task.fields.description.label");
  });

  it("each relationship selector is a labelled form field, prefilled with the linked record", async () => {
    const accounts = { key: "accounts", module: () => ({ name: "accounts" }) as any, cardinality: "many" as const };
    configure({ relationships: [campaign, accounts] });
    const seen: unknown[] = [];
    configureTodosUi({
      selectors: {
        accounts: ({ form, id }) => {
          seen.push(form.getValues(id));
          return <div data-testid="accounts-selector" />;
        },
      },
    });
    const linked = { ...task, relatedMany: (key: string) => (key === "accounts" ? [{ id: "a1", name: "Acme" }] : []) };
    mocks.hasPermission.mockReturnValue(true);
    render(
      <TaskProvider scope={{ key: "campaign", id: "c1" }}>
        <Opener task={linked} />
        <TaskEditor />
      </TaskProvider>,
    );

    const field = await screen.findByTestId("task-editor-related-accounts");
    expect(field.querySelector('[data-slot="field-label"]')?.textContent).toBe("entities.accounts");
    expect(field).toContainElement(screen.getByTestId("accounts-selector"));
    expect(seen.at(-1)).toEqual([{ id: "a1", name: "Acme" }]);
  });

  it("an emptied name is dropped while a notes change in the same half second is saved", async () => {
    vi.useFakeTimers();
    mocks.hasPermission.mockReturnValue(true);
    mocks.patch.mockResolvedValue(undefined);
    render(
      <TaskProvider scope={{ key: "campaign", id: "c1" }}>
        <Opener task={task} />
        <TaskEditor />
      </TaskProvider>,
    );
    fireEvent.change(screen.getByTestId("task-editor-name"), { target: { value: "" } });
    fireEvent.click(screen.getByTestId("blocknote-task"));
    await act(async () => {
      vi.advanceTimersByTime(500);
    });
    expect(mocks.patch).toHaveBeenCalledTimes(1);
    expect(mocks.patch).toHaveBeenCalledWith({ id: "t1", content: [{ type: "paragraph", content: "Bring snacks" }] });
    expect(mocks.patch.mock.calls[0][0]).not.toHaveProperty("name");
    vi.useRealTimers();
  });

  it("an emptied name is not saved", async () => {
    vi.useFakeTimers();
    mocks.hasPermission.mockReturnValue(true);
    mocks.patch.mockResolvedValue(undefined);
    renderEditor();

    fireEvent.change(screen.getByTestId("task-editor-name"), { target: { value: "" } });
    await act(async () => {
      vi.advanceTimersByTime(500);
    });
    expect(mocks.patch).not.toHaveBeenCalled();

    fireEvent.change(screen.getByTestId("task-editor-name"), { target: { value: "New name" } });
    await act(async () => {
      vi.advanceTimersByTime(500);
    });
    expect(mocks.patch).toHaveBeenCalledTimes(1);
    expect(mocks.patch).toHaveBeenCalledWith({ id: "t1", name: "New name" });
  });

  it("name and notes are saved with PATCH only, never PUT", async () => {
    vi.useFakeTimers();
    mocks.hasPermission.mockReturnValue(true);
    mocks.patch.mockResolvedValue(undefined);
    renderEditor();

    fireEvent.change(screen.getByTestId("task-editor-name"), { target: { value: "New name" } });
    fireEvent.click(screen.getByTestId("blocknote-task"));
    await act(async () => {
      vi.advanceTimersByTime(500);
    });
    expect(mocks.patch).toHaveBeenCalledTimes(1);
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("a pending save is sent before the editor closes", async () => {
    mocks.hasPermission.mockReturnValue(true);
    mocks.patch.mockResolvedValue(undefined);
    renderEditor();

    expect(await screen.findByTestId("task-editor")).toBeInTheDocument();
    fireEvent.change(screen.getByTestId("task-editor-name"), { target: { value: "Abc" } });
    await act(async () => {
      fireEvent.keyDown(document, { key: "Escape" });
    });

    await waitFor(() => expect(screen.queryByTestId("task-editor")).toBeNull());
    expect(mocks.patch).toHaveBeenCalledTimes(1);
    expect(mocks.patch).toHaveBeenCalledWith({ id: "t1", name: "Abc" });
  });

  it("a 404 on save closes the editor", async () => {
    vi.useFakeTimers();
    mocks.hasPermission.mockReturnValue(true);
    mocks.patch.mockRejectedValue({ status: 404 });
    renderEditor();

    fireEvent.change(screen.getByTestId("task-editor-name"), { target: { value: "Gone" } });
    await act(async () => {
      vi.advanceTimersByTime(500);
    });
    vi.useRealTimers();

    expect(mocks.errorToast).toHaveBeenCalledWith(expect.objectContaining({ title: "task.errors.save" }));
    await waitFor(() => expect(screen.queryByTestId("task-editor")).toBeNull());
  });

  it.each([400, 403])(
    "a save answered %i shows the error toast and keeps the editor open with the typed values",
    async (status) => {
      vi.useFakeTimers();
      mocks.hasPermission.mockReturnValue(true);
      mocks.patch.mockRejectedValue({ status });
      renderEditor();

      fireEvent.change(screen.getByTestId("task-editor-name"), { target: { value: "Typed" } });
      await act(async () => {
        vi.advanceTimersByTime(500);
      });
      vi.useRealTimers();

      expect(mocks.errorToast).toHaveBeenCalledWith(expect.objectContaining({ title: "task.errors.save" }));
      expect(screen.getByTestId("task-editor")).toBeInTheDocument();
      expect(screen.getByTestId("task-editor-name")).toHaveValue("Typed");
    },
  );

  // Run under the default zone and under TZ=America/New_York: the model's due date is UTC midnight.
  it("the due date field shows the due date's own calendar day, west of UTC too", async () => {
    mocks.hasPermission.mockReturnValue(true);
    renderEditor({ ...task, dueDate: new Date("2026-11-27") });

    const input = (await screen.findByTestId("task-editor-due-date")).querySelector("input") as HTMLInputElement;
    // Day, month and year in the locale's order: 27, 11, 2026 — never 26.
    expect(input.value.split(/\D+/).sort()).toEqual(["11", "2026", "27"]);
  });

  it("a new task created after notes were typed and discarded is created without notes", async () => {
    mocks.hasPermission.mockReturnValue(true);
    mocks.create.mockResolvedValue({ id: "t2", name: "Fresh" });
    // A real (uuid) campaign id: the form validates the prefilled scope link as an entity.
    render(
      <TaskProvider scope={{ key: "campaign", id: "8a1e1c9e-2f4b-4c6d-9a7b-1d2e3f4a5b6c" }}>
        <Opener task={task} />
        <TaskEditor />
      </TaskProvider>,
    );
    await act(async () => {
      fireEvent.keyDown(document, { key: "Escape" });
    });
    await waitFor(() => expect(screen.queryByTestId("task-editor")).toBeNull());

    // Notes typed on a new task, then the editor is closed (discarded) …
    fireEvent.click(screen.getByTestId("open-new"));
    fireEvent.click(await screen.findByTestId("blocknote-task"));
    await act(async () => {
      fireEvent.keyDown(document, { key: "Escape" });
    });
    await waitFor(() => expect(screen.queryByTestId("task-editor")).toBeNull());

    // … and the next new task, saved with a name only, carries no notes.
    fireEvent.click(screen.getByTestId("open-new"));
    fireEvent.change(await screen.findByTestId("task-editor-name"), { target: { value: "Fresh" } });
    await act(async () => {
      fireEvent.submit(screen.getByTestId("task-editor").closest("form") as HTMLFormElement);
    });

    await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(1));
    expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({ name: "Fresh", content: undefined }));
  });
  it("each opening reads the comments again, so another user's comment shows on reopen", async () => {
    mocks.hasPermission.mockReturnValue(true);
    renderEditor();

    await waitFor(() => expect(mocks.findComments).toHaveBeenCalledTimes(1));
    await act(async () => {
      fireEvent.keyDown(document, { key: "Escape" });
    });
    await waitFor(() => expect(screen.queryByTestId("task-editor")).toBeNull());

    fireEvent.click(screen.getByTestId("reopen"));

    await waitFor(() => expect(mocks.findComments).toHaveBeenCalledTimes(2));
    expect(mocks.findComments).toHaveBeenLastCalledWith({ taskId: "t1", fetchAll: true });
  });

  it("a failed comment read shows the load error instead of an unhandled rejection", async () => {
    mocks.hasPermission.mockReturnValue(true);
    mocks.findComments.mockRejectedValue({ status: 500 });
    renderEditor();

    await waitFor(() =>
      expect(mocks.errorToast).toHaveBeenCalledWith(expect.objectContaining({ title: "task.errors.load" })),
    );
    expect(screen.getByTestId("task-editor")).toBeInTheDocument();
  });

  it("a save that resolves after the editor closed does not reopen it", async () => {
    mocks.hasPermission.mockReturnValue(true);
    let resolveToggle: (value: unknown) => void = () => {};
    mocks.toggleComplete.mockReturnValue(new Promise((resolve) => (resolveToggle = resolve)));
    renderEditor();

    fireEvent.click(await screen.findByTestId("task-editor-complete"));
    await act(async () => {
      fireEvent.keyDown(document, { key: "Escape" });
    });
    await waitFor(() => expect(screen.queryByTestId("task-editor")).toBeNull());

    await act(async () => {
      resolveToggle({ ...task, completed: true });
    });

    expect(screen.queryByTestId("task-editor")).toBeNull();
  });

  it("with no scope, Create stays disabled until the required relationship's selector picks a record", async () => {
    configureTodosUi({
      selectors: {
        campaign: ({ form, id }) => (
          <button
            type="button"
            data-testid="campaign-selector"
            onClick={() =>
              form.setValue(id, { id: "8a1e1c9e-2f4b-4c6d-9a7b-1d2e3f4a5b6c", name: "Eclipse" }, { shouldDirty: true })
            }
          />
        ),
      },
    });
    mocks.hasPermission.mockReturnValue(true);
    function NewOpener() {
      const { setNewTask } = useTaskContext();
      return <button data-testid="open-new" onClick={() => setNewTask()} />;
    }
    render(
      <TaskProvider>
        <NewOpener />
        <TaskEditor />
      </TaskProvider>,
    );

    fireEvent.click(screen.getByTestId("open-new"));
    fireEvent.change(await screen.findByTestId("task-editor-name"), { target: { value: "Fresh" } });
    await waitFor(() => expect(screen.getByTestId("modal-button-create")).toBeDisabled());

    fireEvent.click(screen.getByTestId("campaign-selector"));
    await waitFor(() => expect(screen.getByTestId("modal-button-create")).not.toBeDisabled());
  });

  it("newTaskLinks prefills a new task's link and keeps its selector shown", async () => {
    configureTodosUi({
      selectors: {
        campaign: ({ form, id }) => (
          <button
            type="button"
            data-testid="campaign-selector"
            data-value={(form.watch(id) as { name?: string } | undefined)?.name ?? ""}
            onClick={() =>
              form.setValue(id, { id: "9b2f2d0f-3a5c-4d7e-8b8c-2e3f4a5b6c7d", name: "Other" }, { shouldDirty: true })
            }
          />
        ),
      },
    });
    mocks.hasPermission.mockReturnValue(true);
    function NewOpener() {
      const { setNewTask } = useTaskContext();
      return <button data-testid="open-new" onClick={() => setNewTask()} />;
    }
    const links = { campaign: { id: "8a1e1c9e-2f4b-4c6d-9a7b-1d2e3f4a5b6c", name: "Eclipse" } };
    render(
      <TaskProvider>
        <NewOpener />
        <TaskEditor newTaskLinks={links} />
      </TaskProvider>,
    );

    fireEvent.click(screen.getByTestId("open-new"));
    fireEvent.change(await screen.findByTestId("task-editor-name"), { target: { value: "Fresh" } });
    expect(screen.getByTestId("campaign-selector").getAttribute("data-value")).toBe("Eclipse");
    await waitFor(() => expect(screen.getByTestId("modal-button-create")).not.toBeDisabled());

    fireEvent.click(screen.getByTestId("campaign-selector"));
    await waitFor(() => expect(screen.getByTestId("campaign-selector").getAttribute("data-value")).toBe("Other"));
  });

  it("closing an unsaved new task with a name and notes discards it without asking (spec call 9)", async () => {
    mocks.hasPermission.mockReturnValue(true);
    renderEditor();
    await act(async () => {
      fireEvent.keyDown(document, { key: "Escape" });
    });
    await waitFor(() => expect(screen.queryByTestId("task-editor")).toBeNull());

    fireEvent.click(screen.getByTestId("open-new"));
    fireEvent.change(await screen.findByTestId("task-editor-name"), { target: { value: "Draft" } });
    fireEvent.click(screen.getByTestId("blocknote-task"));
    await act(async () => {
      fireEvent.keyDown(document, { key: "Escape" });
    });

    await waitFor(() => expect(screen.queryByTestId("task-editor")).toBeNull());
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.patch).not.toHaveBeenCalled();
  });
});
