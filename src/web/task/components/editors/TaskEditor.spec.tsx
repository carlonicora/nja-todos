import { configureI18n } from "@carlonicora/nextjs-jsonapi";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { type ReactNode, useEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { configureTodos, type TodosWebConfig } from "../../../config/todos.config";
import { configureTodosUi, type TaskLinkPickerProps } from "../../../config/todos.ui.config";
import {
  type NewTaskDefaults,
  TaskProvider,
  useRefreshOnTaskEditorClose,
  useTaskContext,
} from "../../contexts/TaskContext";
import { TaskEditor } from "./TaskEditor";

/** One object for every render, as the real context gives. */
const currentUser = vi.hoisted(() => ({ id: "u1", name: "Carlo" }));

const mocks = vi.hoisted(() => ({
  patch: vi.fn(),
  toggleComplete: vi.fn(),
  changeAssignee: vi.fn(),
  clearAssignee: vi.fn(),
  patchRelationships: vi.fn(),
  findOne: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  delete: vi.fn(),
  findComments: vi.fn(),
  hasPermission: vi.fn(),
  errorToast: vi.fn(),
}));

/** What the editor's `FormDateTime` fields show, and what a user does to them, by field id. */
const dateTimeFields = vi.hoisted(
  () => ({}) as Record<string, { value: Date | undefined; pick: (value: Date) => void; clear: () => void }>,
);

vi.mock("../../data/TaskService", () => ({
  TaskService: {
    patch: mocks.patch,
    toggleComplete: mocks.toggleComplete,
    changeAssignee: mocks.changeAssignee,
    clearAssignee: mocks.clearAssignee,
    patchRelationships: mocks.patchRelationships,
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
          currentUser,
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
  // Like the real field: a picked value is written into the form before `onChange`, a cleared one after it.
  FormDateTime: (p: any) => {
    dateTimeFields[p.id] = {
      value: p.form.watch(p.id) || undefined,
      pick: (value) => {
        p.form.setValue(p.id, value);
        p.onChange?.(value);
      },
      clear: () => {
        p.onChange?.(undefined);
        p.form.setValue(p.id, "");
      },
    };
    return <div data-testid={`datetime-${p.id}`}>{p.form.formState.errors[p.id]?.message}</div>;
  },
  UserSelector: (p: any) => <div data-testid="user-selector-stub" onClick={() => p.onChange?.(undefined)} />,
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

  it("two tasks created in a row get different ids", async () => {
    mocks.hasPermission.mockReturnValue(true);
    mocks.create.mockResolvedValue({ id: "t2", name: "New" });
    function NewOpener() {
      const { setNewTask } = useTaskContext();
      return <button data-testid="open-new" onClick={() => setNewTask()} />;
    }
    render(
      <TaskProvider scope={{ key: "campaign", id: "8a1e1c9e-2f4b-4c6d-9a7b-1d2e3f4a5b6c" }}>
        <NewOpener />
        <TaskEditor />
      </TaskProvider>,
    );

    for (const [index, name] of ["First", "Second"].entries()) {
      fireEvent.click(screen.getByTestId("open-new"));
      fireEvent.change(await screen.findByTestId("task-editor-name"), { target: { value: name } });
      await act(async () => {
        fireEvent.submit(screen.getByTestId("task-editor").closest("form") as HTMLFormElement);
      });
      await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(index + 1));
      await waitFor(() => expect(screen.queryByTestId("task-editor")).toBeNull());
    }

    const [first, second] = mocks.create.mock.calls.map(([created]) => created.id);
    expect(first).toBeTruthy();
    expect(second).toBeTruthy();
    expect(second).not.toBe(first);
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

  describe("links and saves that end access", () => {
    const order = { key: "order", module: () => ({ name: "orders" }) as any, cardinality: "many" as const };
    const customer = { key: "customer", module: () => ({ name: "customers" }) as any, cardinality: "one" as const };
    const linkedTask = {
      ...task,
      related: (key: string) => (key === "customer" ? { id: "k1", name: "Acme" } : undefined),
      relatedMany: (key: string) =>
        key === "order"
          ? [
              { id: "o1", name: "Order 1", number: 1 },
              { id: "o2", name: "Order 2", number: 2 },
            ]
          : [],
    };
    let picker: TaskLinkPickerProps | undefined;
    const LinkPicker = (props: TaskLinkPickerProps) => {
      picker = props;
      return <div data-testid="link-picker" />;
    };

    function renderOnOrder(edited: any = linkedTask) {
      return render(
        <TaskProvider scope={{ key: "order", id: "o1" }}>
          <Opener task={edited} />
          <TaskEditor />
        </TaskProvider>,
      );
    }

    beforeEach(() => {
      picker = undefined;
      mocks.hasPermission.mockReturnValue(true);
      configure({ relationships: [order, customer] });
      configureTodosUi({
        linkPicker: LinkPicker,
        selectors: { customer: () => <div data-testid="customer-selector" /> },
      });
    });

    it("shows the injected picker instead of the per-type selectors", async () => {
      renderOnOrder();

      const field = await screen.findByTestId("task-editor-links");
      expect(field).toContainElement(screen.getByTestId("link-picker"));
      expect(field.querySelector('[data-slot="field-label"]')?.textContent).toBe("task.fields.relationships.label");
      expect(document.querySelector('[data-testid^="task-editor-related-"]')).toBeNull();
      expect(picker!.relationships.map((relationship) => relationship.key)).toEqual(["order", "customer"]);
      expect(picker!.disabled).toBe(false);
    });

    it("leaves the page's own record out of the picker and keeps it on save", async () => {
      mocks.patchRelationships.mockResolvedValue(linkedTask);
      renderOnOrder();

      await screen.findByTestId("task-editor-links");
      expect(picker!.value.order).toEqual([{ id: "o2", name: "Order 2" }]);

      await act(async () => picker!.onChange({ order: [] }));
      expect(mocks.patchRelationships).toHaveBeenCalledWith({
        id: "t1",
        related: { order: ["o1"], customer: "k1" },
      });
      expect(picker!.value.order).toEqual([]);
    });

    it("saves the page's own record once when the picker adds it again", async () => {
      mocks.patchRelationships.mockResolvedValue(linkedTask);
      renderOnOrder();

      await screen.findByTestId("task-editor-links");
      await act(async () =>
        picker!.onChange({
          order: [
            { id: "o1", name: "Order 1" },
            { id: "o2", name: "Order 2" },
          ],
        }),
      );
      expect(mocks.patchRelationships).toHaveBeenCalledWith({
        id: "t1",
        related: { order: ["o1", "o2"], customer: "k1" },
      });
      expect(picker!.value.order).toEqual([{ id: "o2", name: "Order 2" }]);
    });

    it("converts a one link to an array and back, the last chosen record winning", async () => {
      mocks.patchRelationships.mockResolvedValue(linkedTask);
      renderOnOrder();

      await screen.findByTestId("task-editor-links");
      expect(picker!.value.customer).toEqual([{ id: "k1", name: "Acme" }]);

      await act(async () =>
        picker!.onChange({ ...picker!.value, customer: [...picker!.value.customer, { id: "k2", name: "Other" }] }),
      );
      expect(mocks.patchRelationships).toHaveBeenLastCalledWith({
        id: "t1",
        related: { order: ["o1", "o2"], customer: "k2" },
      });

      await act(async () => picker!.onChange({ ...picker!.value, customer: [] }));
      expect(mocks.patchRelationships).toHaveBeenLastCalledWith({
        id: "t1",
        related: { order: ["o1", "o2"], customer: undefined },
      });
    });

    it("does not offer an immutable link on a saved task", async () => {
      configure({ relationships: [order, { ...customer, immutable: true }] });
      renderOnOrder();

      await screen.findByTestId("task-editor-links");
      expect(picker!.relationships.map((relationship) => relationship.key)).toEqual(["order"]);
      expect(picker!.value).not.toHaveProperty("customer");

      fireEvent.click(screen.getByTestId("open-new"));
      await waitFor(() =>
        expect(picker!.relationships.map((relationship) => relationship.key)).toEqual(["order", "customer"]),
      );
    });

    it("uses the relationship's label for a linked record", async () => {
      configure({ relationships: [{ ...order, label: (entity: any) => `#${entity.number}` }, customer] });
      renderOnOrder();

      await screen.findByTestId("task-editor-links");
      expect(picker!.value.order).toEqual([{ id: "o2", name: "#2" }]);
    });

    it("says that some links are hidden", async () => {
      const { unmount } = renderOnOrder({ ...linkedTask, hasHiddenLinks: true });
      expect((await screen.findByTestId("task-editor-hidden-links")).textContent).toBe("task.fields.related.hidden");
      unmount();

      renderOnOrder({ ...linkedTask, hasHiddenLinks: false });
      await screen.findByTestId("task-editor");
      expect(screen.queryByTestId("task-editor-hidden-links")).toBeNull();
    });

    it("does not put the task back into the context after a notes-only save", async () => {
      vi.useFakeTimers();
      mocks.patch.mockResolvedValue({ ...linkedTask, completed: true });
      renderOnOrder();

      fireEvent.click(screen.getByTestId("blocknote-task"));
      await act(async () => {
        vi.advanceTimersByTime(500);
      });
      expect(mocks.patch).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId("task-editor-complete").textContent).toBe("task.buttons.mark_complete");

      fireEvent.change(screen.getByTestId("task-editor-name"), { target: { value: "New name" } });
      await act(async () => {
        vi.advanceTimersByTime(500);
      });
      expect(screen.getByTestId("task-editor-complete").textContent).toBe("task.buttons.completed");
    });

    it("closes without a toast when a save returns undefined", async () => {
      mocks.patchRelationships.mockResolvedValue(undefined);
      renderOnOrder();

      await screen.findByTestId("task-editor-links");
      await act(async () => picker!.onChange({ order: [] }));

      await waitFor(() => expect(screen.queryByTestId("task-editor")).toBeNull());
      expect(mocks.errorToast).not.toHaveBeenCalled();
    });

    it("stays open with the stored links when the record just chosen is not found", async () => {
      mocks.patchRelationships.mockRejectedValue({ status: 404 });
      mocks.findOne.mockResolvedValue(linkedTask);
      renderOnOrder();

      await screen.findByTestId("task-editor-links");
      await act(async () =>
        picker!.onChange({ ...picker!.value, order: [...picker!.value.order, { id: "o9", name: "Deleted" }] }),
      );

      expect(mocks.errorToast).toHaveBeenCalledTimes(1);
      expect(mocks.errorToast).toHaveBeenCalledWith(expect.objectContaining({ title: "task.errors.save" }));
      expect(screen.getByTestId("task-editor")).toBeInTheDocument();
      expect(picker!.value.order).toEqual([{ id: "o2", name: "Order 2" }]);
    });

    it("closes when a link save finds the task itself gone", async () => {
      mocks.patchRelationships.mockRejectedValue({ status: 404 });
      mocks.findOne.mockRejectedValue({ status: 404 });
      renderOnOrder();

      await screen.findByTestId("task-editor-links");
      await act(async () => picker!.onChange({ order: [] }));

      await waitFor(() => expect(screen.queryByTestId("task-editor")).toBeNull());
      expect(mocks.errorToast).toHaveBeenCalledTimes(1);
    });

    it("closes without a toast when a notes-only save returns undefined", async () => {
      vi.useFakeTimers();
      mocks.patch.mockResolvedValue(undefined);
      renderOnOrder();

      fireEvent.click(screen.getByTestId("blocknote-task"));
      await act(async () => {
        vi.advanceTimersByTime(500);
      });
      vi.useRealTimers();

      await waitFor(() => expect(screen.queryByTestId("task-editor")).toBeNull());
      expect(mocks.errorToast).not.toHaveBeenCalled();
    });

    it("closes without a toast when clearing the assignee ends access", async () => {
      mocks.clearAssignee.mockResolvedValue(undefined);
      mocks.findOne.mockRejectedValue({ status: 404 });
      renderOnOrder();

      await screen.findByTestId("task-editor");
      await act(async () => {
        fireEvent.click(screen.getByTestId("user-selector-stub"));
      });

      await waitFor(() => expect(screen.queryByTestId("task-editor")).toBeNull());
      expect(mocks.clearAssignee).toHaveBeenCalledWith({ taskId: "t1" });
      expect(mocks.errorToast).not.toHaveBeenCalled();
    });

    it("a save that ends access leaves a task opened in the meantime alone", async () => {
      let resolveToggle: (value: unknown) => void = () => {};
      mocks.toggleComplete.mockReturnValue(new Promise((resolve) => (resolveToggle = resolve)));
      renderOnOrder();

      fireEvent.click(await screen.findByTestId("task-editor-complete"));
      fireEvent.click(screen.getByTestId("open-new"));
      await waitFor(() => expect(screen.queryByTestId("task-editor-complete")).toBeNull());
      await act(async () => {
        resolveToggle(undefined);
      });

      expect(screen.getByTestId("task-editor")).toBeInTheDocument();
    });
  });

  describe("the planned slot", () => {
    /** Local time, December 2026. */
    const at = (day: number, hour: number) => new Date(2026, 11, day, hour);
    const slotTask = { ...task, startsAt: at(7, 9), endsAt: at(7, 11) };
    const scopeId = "8a1e1c9e-2f4b-4c6d-9a7b-1d2e3f4a5b6c";

    const pick = (field: "startsAt" | "endsAt", value: Date) => act(async () => dateTimeFields[field].pick(value));
    const clear = (field: "startsAt" | "endsAt") => act(async () => dateTimeFields[field].clear());
    const expectFields = (startsAt: Date | undefined, endsAt: Date | undefined) => {
      expect(dateTimeFields.startsAt.value).toEqual(startsAt);
      expect(dateTimeFields.endsAt.value).toEqual(endsAt);
    };
    const submit = () =>
      act(async () => {
        fireEvent.submit(screen.getByTestId("task-editor").closest("form") as HTMLFormElement);
      });

    function NewOpener({ defaults }: { defaults?: NewTaskDefaults }) {
      const { setNewTask } = useTaskContext();
      return <button data-testid="open-new" onClick={() => setNewTask(defaults)} />;
    }

    async function openNewTask(defaults?: NewTaskDefaults) {
      render(
        <TaskProvider scope={{ key: "campaign", id: scopeId }}>
          <NewOpener defaults={defaults} />
          <TaskEditor />
        </TaskProvider>,
      );
      fireEvent.click(screen.getByTestId("open-new"));
      fireEvent.change(await screen.findByTestId("task-editor-name"), { target: { value: "Fresh" } });
    }

    it("without the timeline option there are no Start and End fields, and a task is saved without them", async () => {
      configure();
      await openNewTask();
      expect(screen.getByTestId("task-editor-priority")).toBeInTheDocument();
      expect(screen.queryByTestId("task-editor-starts-at")).toBeNull();
      expect(screen.queryByTestId("task-editor-ends-at")).toBeNull();
      await submit();
      await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(1));
      expect(mocks.create.mock.calls[0][0]).toMatchObject({ name: "Fresh", startsAt: undefined, endsAt: undefined });
    });

    beforeEach(() => {
      configure({ timeline: true });
      for (const id of Object.keys(dateTimeFields)) delete dateTimeFields[id];
      mocks.hasPermission.mockReturnValue(true);
      mocks.patch.mockImplementation(async (changes: object) => ({ ...slotTask, ...changes }));
      mocks.create.mockResolvedValue({ id: "t2", name: "Fresh" });
    });

    it("a saved task shows its slot", async () => {
      renderEditor(slotTask);

      expect(await screen.findByTestId("task-editor-starts-at")).toContainElement(
        screen.getByTestId("datetime-startsAt"),
      );
      expect(screen.getByTestId("task-editor-ends-at")).toContainElement(screen.getByTestId("datetime-endsAt"));
      expectFields(at(7, 9), at(7, 11));
    });

    it("a new task starts with the due date it is opened with", async () => {
      await openNewTask({ dueDate: at(9, 0) });
      await submit();

      await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(1));
      expect(mocks.create).toHaveBeenCalledWith(
        expect.objectContaining({ dueDate: at(9, 0), startsAt: undefined, endsAt: undefined }),
      );
    });

    it("filling Start on an empty slot sets End one hour later and saves both", async () => {
      renderEditor();
      await screen.findByTestId("task-editor");
      await pick("startsAt", at(7, 9));

      expect(mocks.patch).toHaveBeenCalledTimes(1);
      expect(mocks.patch).toHaveBeenCalledWith({ id: "t1", startsAt: at(7, 9), endsAt: at(7, 10) });
      expectFields(at(7, 9), at(7, 10));
    });

    it("filling End on an empty slot sets Start one hour earlier and saves both", async () => {
      renderEditor();
      await screen.findByTestId("task-editor");
      await pick("endsAt", at(7, 9));

      expect(mocks.patch).toHaveBeenCalledTimes(1);
      expect(mocks.patch).toHaveBeenCalledWith({ id: "t1", startsAt: at(7, 8), endsAt: at(7, 9) });
      expectFields(at(7, 8), at(7, 9));
    });

    it("an End before Start shows an error and is not saved; changing Start clears it", async () => {
      renderEditor(slotTask);
      await screen.findByTestId("task-editor");
      await pick("endsAt", at(7, 8));

      expect(mocks.patch).not.toHaveBeenCalled();
      expect(screen.getByTestId("datetime-endsAt").textContent).toBe("task.fields.ends_at.error");
      expectFields(at(7, 9), at(7, 8));

      await pick("startsAt", at(8, 9));
      expect(mocks.patch).toHaveBeenCalledTimes(1);
      expect(mocks.patch).toHaveBeenCalledWith({ id: "t1", startsAt: at(8, 9), endsAt: at(8, 10) });
      expect(screen.getByTestId("datetime-endsAt").textContent).toBe("");
      expectFields(at(8, 9), at(8, 10));
    });

    it("tells the view behind to reload only once a running slot save has answered", async () => {
      let answer!: (task: unknown) => void;
      mocks.patch.mockReturnValue(new Promise((resolve) => (answer = resolve)));
      const reload = vi.fn();
      function View() {
        useRefreshOnTaskEditorClose(reload);
        return null;
      }
      render(
        <TaskProvider>
          <Opener task={slotTask} />
          <View />
          <TaskEditor />
        </TaskProvider>,
      );
      await screen.findByTestId("task-editor");
      await pick("startsAt", at(9, 10));
      await act(async () => {
        fireEvent.keyDown(document, { key: "Escape" });
      });
      expect(mocks.patch).toHaveBeenCalledTimes(1);
      expect(reload).not.toHaveBeenCalled();

      await act(async () => answer({ ...slotTask, startsAt: at(9, 10), endsAt: at(9, 12) }));
      await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    });

    it("an End still after Start is saved, and Start stays", async () => {
      renderEditor(slotTask);
      await screen.findByTestId("task-editor");
      await pick("endsAt", at(8, 12));

      expect(mocks.patch).toHaveBeenCalledTimes(1);
      expect(mocks.patch).toHaveBeenCalledWith({ id: "t1", startsAt: at(7, 9), endsAt: at(8, 12) });
      expect(screen.getByTestId("datetime-endsAt").textContent).toBe("");
      expectFields(at(7, 9), at(8, 12));
    });

    it("moving Start moves End with it", async () => {
      renderEditor(slotTask);
      await screen.findByTestId("task-editor");
      await pick("startsAt", at(9, 10));

      expect(mocks.patch).toHaveBeenCalledTimes(1);
      expect(mocks.patch).toHaveBeenCalledWith({ id: "t1", startsAt: at(9, 10), endsAt: at(9, 12) });
      expectFields(at(9, 10), at(9, 12));
    });

    it.each(["startsAt", "endsAt"] as const)("clearing %s clears both", async (field) => {
      renderEditor(slotTask);
      await screen.findByTestId("task-editor");
      await clear(field);

      expect(mocks.patch).toHaveBeenCalledTimes(1);
      expect(mocks.patch).toHaveBeenCalledWith({ id: "t1", startsAt: null, endsAt: null });
      expectFields(undefined, undefined);
    });

    it("a new task is created with its slot", async () => {
      await openNewTask();
      await pick("startsAt", at(7, 9));
      await submit();

      await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(1));
      expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({ startsAt: at(7, 9), endsAt: at(7, 10) }));
      expect(mocks.patch).not.toHaveBeenCalled();
    });

    it("a new task whose slot was cleared is created without one", async () => {
      await openNewTask();
      await pick("startsAt", at(7, 9));
      await clear("endsAt");
      await submit();

      await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(1));
      expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({ startsAt: undefined, endsAt: undefined }));
    });

    it("a new task cannot be created while End shows its error", async () => {
      await openNewTask();
      await waitFor(() => expect(screen.getByTestId("modal-button-create")).not.toBeDisabled());
      await pick("startsAt", at(7, 9));
      await pick("endsAt", at(7, 8));

      expect(screen.getByTestId("modal-button-create")).toBeDisabled();
      // A submit that does not go through the button is refused too, and the sheet stays open.
      await submit();
      expect(mocks.create).not.toHaveBeenCalled();
      expect(screen.getByTestId("task-editor")).toBeInTheDocument();
    });

    it("the End error is gone when the editor is opened again", async () => {
      renderEditor(slotTask);
      await screen.findByTestId("task-editor");
      await pick("endsAt", at(7, 8));
      await act(async () => {
        fireEvent.keyDown(document, { key: "Escape" });
      });
      await waitFor(() => expect(screen.queryByTestId("task-editor")).toBeNull());

      fireEvent.click(screen.getByTestId("reopen"));
      await screen.findByTestId("task-editor");
      expect(screen.getByTestId("datetime-endsAt").textContent).toBe("");
      expectFields(at(7, 9), at(7, 11));
      expect(mocks.patch).not.toHaveBeenCalled();
    });

    it("saves nothing for a user without Update on the task", async () => {
      mocks.hasPermission.mockReturnValue(false);
      renderEditor(slotTask);
      await screen.findByTestId("task-editor");
      await pick("startsAt", at(9, 10));

      expect(mocks.patch).not.toHaveBeenCalled();
    });

    it("a slot save that fails shows the save error", async () => {
      mocks.patch.mockRejectedValue({ status: 400 });
      renderEditor(slotTask);
      await screen.findByTestId("task-editor");
      await pick("startsAt", at(9, 10));

      expect(mocks.errorToast).toHaveBeenCalledWith(expect.objectContaining({ title: "task.errors.save" }));
      expect(screen.getByTestId("task-editor")).toBeInTheDocument();
    });
  });
});
