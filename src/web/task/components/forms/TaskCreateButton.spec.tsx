import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  setNewTask: vi.fn(),
  hasPermission: vi.fn(),
  scope: undefined as { key: string; id: string } | undefined,
}));

vi.mock("../../contexts/TaskContext", () => ({
  useTaskContext: () => ({ setNewTask: mocks.setNewTask, scope: mocks.scope }),
}));
vi.mock(
  "@carlonicora/nextjs-jsonapi/contexts",
  () =>
    new Proxy(
      { useCurrentUserContext: () => ({ hasPermissionToModule: mocks.hasPermission }), then: undefined },
      { has: () => true },
    ),
);
vi.mock("@carlonicora/nextjs-jsonapi/core", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@carlonicora/nextjs-jsonapi/core")>()),
  Modules: { Task: { name: "tasks" }, TaskComment: { name: "taskcomments" }, User: { name: "users" } },
}));
vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));

import { configureTodos, type TodosWebRelationshipConfig } from "../../../config/todos.config";
import { configureTodosUi } from "../../../config/todos.ui.config";
import { TaskCreateButton } from "./TaskCreateButton";

const owner: TodosWebRelationshipConfig = {
  key: "owner",
  module: () => ({ name: "owners" }) as never,
  cardinality: "one",
  required: true,
};
const Selector = () => <div />;

describe("TaskCreateButton", () => {
  beforeEach(() => {
    vi.stubGlobal(Symbol.for("nja-todos.config") as unknown as string, undefined);
    vi.stubGlobal(Symbol.for("nja-todos.ui") as unknown as string, undefined);
    mocks.hasPermission.mockReset();
    mocks.hasPermission.mockReturnValue(true);
    mocks.scope = undefined;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("is hidden without Create permission", () => {
    configureTodos({ relationships: [] });
    mocks.hasPermission.mockReturnValue(false);
    render(<TaskCreateButton />);
    expect(screen.queryByTestId("task-create")).toBeNull();
  });

  it("is hidden on an unscoped page when a required link has no selector to pick it", () => {
    configureTodos({ relationships: [owner] });
    render(<TaskCreateButton />);
    expect(screen.queryByTestId("task-create")).toBeNull();
  });

  it("is shown on an unscoped page when the app injected the required link's selector", () => {
    configureTodos({ relationships: [owner] });
    configureTodosUi({ selectors: { owner: Selector } });
    render(<TaskCreateButton />);
    expect(screen.getByTestId("task-create")).toBeTruthy();
  });

  it("is shown on an unscoped page when the app injected one picker for every link", () => {
    configureTodos({ relationships: [owner] });
    configureTodosUi({ linkPicker: Selector });
    render(<TaskCreateButton />);
    expect(screen.getByTestId("task-create")).toBeTruthy();
  });

  it("is shown when the page's scope fills the required link", () => {
    configureTodos({ relationships: [owner] });
    mocks.scope = { key: "owner", id: "o1" };
    render(<TaskCreateButton />);
    expect(screen.getByTestId("task-create")).toBeTruthy();
  });

  it("ignores required many links and read-only links: they never block a create", () => {
    configureTodos({
      relationships: [
        { ...owner, key: "members", cardinality: "many" },
        { ...owner, key: "origin", readOnly: true },
      ],
    });
    render(<TaskCreateButton />);
    expect(screen.getByTestId("task-create")).toBeTruthy();
  });
});
