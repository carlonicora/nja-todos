import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TaskCommentProvider } from "../../contexts/TaskCommentContext";
import { TaskCommentEditor } from "./TaskCommentEditor";

const mocks = vi.hoisted(() => ({ findMany: vi.fn(), create: vi.fn(), errorToast: vi.fn() }));

vi.mock("../../data/TaskCommentService", () => ({
  TaskCommentService: { findMany: mocks.findMany, create: mocks.create, update: vi.fn(), delete: vi.fn() },
}));
vi.mock(
  "@carlonicora/nextjs-jsonapi/contexts",
  () =>
    new Proxy(
      {
        useCurrentUserContext: () => ({
          currentUser: { id: "u1", name: "Carlo" },
          hasPermissionToModule: () => true,
        }),
        SharedProvider: ({ children }: { children: ReactNode }) => children,
        then: undefined,
      },
      { has: () => true },
    ),
);
// The stub editor reports either an empty document or one paragraph, as BlockNote's onChange(blocks, isEmpty).
vi.mock("@carlonicora/nextjs-jsonapi/components", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@carlonicora/nextjs-jsonapi/components")>()),
  BlockNoteEditorContainer: (p: any) => (
    <>
      <button data-testid="type-empty" onClick={() => p.onChange?.([{ type: "paragraph", content: [] }], true)} />
      <button
        data-testid="type-text"
        onClick={() => p.onChange?.([{ type: "paragraph", content: "See you Friday" }], false)}
      />
    </>
  ),
  UserAvatar: () => null,
  errorToast: mocks.errorToast,
}));
vi.mock("@carlonicora/nextjs-jsonapi/core", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@carlonicora/nextjs-jsonapi/core")>()),
  Modules: { Task: { name: "tasks" }, TaskComment: { name: "taskcomments" }, User: { name: "users" } },
}));

function renderEditor() {
  return render(
    <TaskCommentProvider task={{ id: "t1" } as any}>
      <TaskCommentEditor />
    </TaskCommentProvider>,
  );
}

describe("TaskCommentEditor", () => {
  beforeEach(() => {
    vi.stubGlobal(Symbol.for("nja-todos.ui") as unknown as string, undefined);
    Object.values(mocks).forEach((mock) => mock.mockReset());
    mocks.findMany.mockResolvedValue([]);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("an untouched or emptied comment cannot be submitted", async () => {
    renderEditor();

    expect(screen.getByTestId("task-comment-submit")).toBeDisabled();
    fireEvent.click(screen.getByTestId("type-text"));
    fireEvent.click(screen.getByTestId("type-empty"));
    expect(screen.getByTestId("task-comment-submit")).toBeDisabled();

    await act(async () => {
      fireEvent.click(screen.getByTestId("task-comment-submit"));
    });
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("a comment with text is sent as the blocks array the editor produced", async () => {
    mocks.create.mockResolvedValue({ id: "k1", content: [] });
    renderEditor();

    fireEvent.click(screen.getByTestId("type-text"));
    expect(screen.getByTestId("task-comment-submit")).not.toBeDisabled();
    fireEvent.click(screen.getByTestId("task-comment-submit"));

    await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(1));
    expect(mocks.create).toHaveBeenCalledWith(
      expect.objectContaining({ taskId: "t1", content: [{ type: "paragraph", content: "See you Friday" }] }),
    );
  });
});
