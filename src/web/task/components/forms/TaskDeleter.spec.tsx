import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  push: vi.fn(),
  delete: vi.fn(),
  scope: undefined as { key: string; id: string } | undefined,
}));

vi.mock("../../data/TaskService", () => ({ TaskService: { delete: mocks.delete } }));

vi.mock("../../contexts/TaskContext", () => ({ useTaskContext: () => ({ scope: mocks.scope }) }));

vi.mock(
  "@carlonicora/nextjs-jsonapi/client",
  () =>
    new Proxy(
      {
        useI18nRouter: () => ({ push: mocks.push }),
        usePageUrlGenerator: () => (params: { page: string }) => `/en${params.page}`,
        then: undefined,
      },
      { has: () => true },
    ),
);

// The confirmation dialog is the library's: the stub confirms at once, the way a confirmed delete ends.
vi.mock("@carlonicora/nextjs-jsonapi/components", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@carlonicora/nextjs-jsonapi/components")>()),
  CommonDeleter: (props: { deleteFunction: () => Promise<void>; onSuccess?: () => void; redirectTo?: string }) => (
    <button
      data-testid="confirm-delete"
      data-redirect-to={props.redirectTo ?? ""}
      onClick={async () => {
        await props.deleteFunction();
        props.onSuccess?.();
      }}
    />
  ),
}));

import { configureTodos } from "../../../config/todos.config";
import { TaskDeleter } from "./TaskDeleter";

const task = { id: "t1", name: "Print handouts" } as never;

async function confirmDelete(onDeleted: () => void) {
  render(<TaskDeleter task={task} onDeleted={onDeleted} />);
  fireEvent.click(screen.getByTestId("confirm-delete"));
  await vi.waitFor(() => expect(onDeleted).toHaveBeenCalledTimes(1));
}

describe("TaskDeleter", () => {
  beforeEach(() => {
    vi.stubGlobal(Symbol.for("nja-todos.config") as unknown as string, undefined);
    mocks.push.mockReset();
    mocks.delete.mockReset();
    mocks.delete.mockResolvedValue(undefined);
    mocks.scope = undefined;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("with pageUrl, deleting from an unscoped editor closes it and goes to the module page", async () => {
    configureTodos({ relationships: [], pageUrl: "/tasks" });
    const onDeleted = vi.fn();

    await confirmDelete(onDeleted);

    expect(mocks.delete).toHaveBeenCalledWith({ id: "t1" });
    expect(mocks.push).toHaveBeenCalledWith("/en/tasks");
  });

  it("with pageUrl, a scoped editor (a record's own page) stays on that page", async () => {
    configureTodos({ relationships: [], pageUrl: "/tasks" });
    mocks.scope = { key: "campaign", id: "c1" };
    const onDeleted = vi.fn();

    await confirmDelete(onDeleted);

    expect(mocks.push).not.toHaveBeenCalled();
  });

  it("without pageUrl there is no redirect after delete", async () => {
    configureTodos({ relationships: [] });
    const onDeleted = vi.fn();

    await confirmDelete(onDeleted);

    expect(mocks.delete).toHaveBeenCalledWith({ id: "t1" });
    expect(mocks.push).not.toHaveBeenCalled();
  });
});
