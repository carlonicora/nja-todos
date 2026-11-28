import { configureI18n } from "@carlonicora/nextjs-jsonapi";
import { Action } from "@carlonicora/nextjs-jsonapi/core";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TaskCommentProvider } from "../../contexts/TaskCommentContext";
import { TaskCommentList } from "./TaskCommentList";

const mocks = vi.hoisted(() => ({
  findMany: vi.fn(),
  update: vi.fn(),
  delete: vi.fn(),
  hasPermission: vi.fn(),
}));

vi.mock("../../data/TaskCommentService", () => ({
  TaskCommentService: { findMany: mocks.findMany, update: mocks.update, delete: mocks.delete, create: vi.fn() },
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
        useDateFormatter: () => ({ relative: () => "2 hours ago", format: () => "" }),
        useMountedNow: () => new Date(),
        SharedProvider: ({ children }: { children: ReactNode }) => children,
        then: undefined,
      },
      { has: () => true },
    ),
);
vi.mock("@carlonicora/nextjs-jsonapi/components", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@carlonicora/nextjs-jsonapi/components")>()),
  BlockNoteEditorContainer: (p: any) => (
    <div
      data-testid={p.onChange ? "comment-editor" : "comment-view"}
      onClick={() => p.onChange?.([{ type: "paragraph" }], false)}
    />
  ),
}));
vi.mock("@carlonicora/nextjs-jsonapi/core", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@carlonicora/nextjs-jsonapi/core")>()),
  Modules: { Task: { name: "tasks" }, TaskComment: { name: "taskcomments" }, User: { name: "users" } },
}));

const comments = [
  { id: "k1", content: [], owner: { id: "u1", name: "Carlo" }, createdAt: new Date() },
  { id: "k2", content: [], owner: { id: "u2", name: "Ada" }, createdAt: new Date() },
  { id: "k3", content: [], owner: undefined, createdAt: new Date() },
];

function renderList() {
  return render(
    <TaskCommentProvider task={{ id: "t1" } as any}>
      <TaskCommentList />
    </TaskCommentProvider>,
  );
}

describe("TaskCommentList", () => {
  beforeEach(() => {
    vi.stubGlobal(Symbol.for("nja-todos.ui") as unknown as string, undefined);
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
    mocks.findMany.mockResolvedValue(comments);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("the author sees edit and delete on their own comment only", async () => {
    mocks.hasPermission.mockReturnValue(true);
    renderList();

    const own = within(await screen.findByTestId("task-comment-k1"));
    expect(own.getByTestId("task-comment-edit")).toBeInTheDocument();
    expect(own.getByTestId("task-comment-delete")).toBeInTheDocument();
    expect(own.getByText("Carlo")).toBeInTheDocument();
    expect(own.getByText("2 hours ago")).toBeInTheDocument();

    const other = within(screen.getByTestId("task-comment-k2"));
    expect(other.queryByTestId("task-comment-edit")).toBeNull();
    expect(other.queryByTestId("task-comment-delete")).toBeNull();

    const orphan = within(screen.getByTestId("task-comment-k3"));
    expect(orphan.queryByTestId("task-comment-edit")).toBeNull();
    expect(orphan.queryByTestId("task-comment-delete")).toBeNull();
    expect(orphan.queryByText("Carlo")).toBeNull();
    expect(orphan.queryByText("Ada")).toBeNull();
  });

  it("the comments title is a level-3 heading and the age is a muted caption", async () => {
    mocks.hasPermission.mockReturnValue(true);
    renderList();

    await screen.findByTestId("task-comment-k1");
    expect(screen.getByRole("heading", { level: 3, name: "entities.taskcomments" })).toBeInTheDocument();
    expect(within(screen.getByTestId("task-comment-k1")).getByText("2 hours ago").className).toContain(
      "text-muted-foreground text-xs",
    );
  });

  it("without write permission on comments nobody sees the controls", async () => {
    mocks.hasPermission.mockImplementation(({ action }: { action: Action }) => action === Action.Read);
    renderList();

    expect(await screen.findByTestId("task-comment-k1")).toBeInTheDocument();
    expect(screen.getByTestId("task-comment-k2")).toBeInTheDocument();
    expect(screen.getByTestId("task-comment-k3")).toBeInTheDocument();
    expect(screen.queryByTestId("task-comment-edit")).toBeNull();
    expect(screen.queryByTestId("task-comment-delete")).toBeNull();
  });

  it("without read permission the list is not rendered", async () => {
    mocks.hasPermission.mockReturnValue(false);
    const { container } = renderList();

    await act(async () => {});
    expect(container).toBeEmptyDOMElement();
  });

  it("editing saves the new text with PUT and shows it", async () => {
    mocks.hasPermission.mockReturnValue(true);
    mocks.update.mockResolvedValue({ ...comments[0], content: [{ type: "paragraph" }] });
    renderList();

    const own = within(await screen.findByTestId("task-comment-k1"));
    fireEvent.click(own.getByTestId("task-comment-edit"));
    fireEvent.click(own.getByTestId("comment-editor"));
    await act(async () => {
      fireEvent.click(own.getByTestId("task-comment-edit-save"));
    });

    expect(mocks.update).toHaveBeenCalledWith({ id: "k1", content: [{ type: "paragraph" }], taskId: "t1" });
    await waitFor(() => expect(own.queryByTestId("comment-editor")).toBeNull());

    fireEvent.click(own.getByTestId("task-comment-edit"));
    expect(own.getByTestId("comment-editor")).toBeInTheDocument();
    fireEvent.click(own.getByTestId("task-comment-cancel"));
    expect(own.queryByTestId("comment-editor")).toBeNull();
    expect(own.getByTestId("comment-view")).toBeInTheDocument();
    expect(mocks.update).toHaveBeenCalledTimes(1);
  });

  it("delete asks for confirmation, then removes the comment", async () => {
    mocks.hasPermission.mockReturnValue(true);
    mocks.delete.mockResolvedValue(undefined);
    renderList();

    const own = within(await screen.findByTestId("task-comment-k1"));
    fireEvent.click(own.getByTestId("task-comment-delete"));
    expect(mocks.delete).not.toHaveBeenCalled();

    const dialog = await screen.findByRole("alertdialog");
    await act(async () => {
      fireEvent.click(within(dialog).getByRole("button", { name: "ui.buttons.delete" }));
    });

    expect(mocks.delete).toHaveBeenCalledWith({ id: "k1" });
    await waitFor(() => expect(screen.queryByTestId("task-comment-k1")).toBeNull());
  });
});
