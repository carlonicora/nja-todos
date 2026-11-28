import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ canRead: true }));

// next/navigation is deliberately NOT mocked: the container reads ?tab= from window.location,
// so a useSearchParams call (which needs a <Suspense> above it) would throw here.

// The list and the board have their own specs; here they only show which one is mounted.
vi.mock("../lists/TasksList", () => ({
  TasksList: (p: any) => (
    <div data-testid="tasks-list" data-type={p.type ?? ""} data-scope={p.scope?.id ?? ""}>
      {p.headerControl}
    </div>
  ),
}));
vi.mock("../EisenhowerMatrixBoard", () => ({
  EisenhowerMatrixBoardTab: (p: any) => <div data-testid="matrix">{p.headerControl}</div>,
}));

vi.mock("@carlonicora/nextjs-jsonapi/components", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@carlonicora/nextjs-jsonapi/components")>();
  return { ...actual, RoundPageContainer: ({ children }: any) => <>{children}</> };
});

vi.mock(
  "@carlonicora/nextjs-jsonapi/contexts",
  () =>
    new Proxy(
      {
        useCurrentUserContext: () => ({ currentUser: { id: "u1" }, hasPermissionToModule: () => mocks.canRead }),
        then: undefined,
      },
      { has: () => true },
    ),
);

// Modules.X throws "not registered" at render in tests (ModuleRegistry.get).
vi.mock("@carlonicora/nextjs-jsonapi/core", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@carlonicora/nextjs-jsonapi/core")>();
  return { ...actual, Modules: { Task: { name: "tasks" }, TaskComment: { name: "taskcomments" } } };
});

import { TaskListContainer } from "./TaskListContainer";

describe("TaskListContainer", () => {
  let initialAddress: string;

  beforeEach(() => {
    initialAddress = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    mocks.canRead = true;
  });

  // The address is shared by every test in the worker: put it back so nothing leaks.
  afterEach(() => {
    window.history.replaceState(null, "", initialAddress);
  });

  it("scoped: shows the Tasks and Matrix views, list first", () => {
    render(<TaskListContainer scope={{ key: "campaign", id: "c1" }} />);

    expect(screen.getByTestId("task-view-list")).toBeInTheDocument();
    expect(screen.getByTestId("task-view-matrix")).toBeInTheDocument();
    expect(screen.queryByTestId("task-view-assigned")).not.toBeInTheDocument();
    expect(screen.getByTestId("tasks-list").getAttribute("data-scope")).toBe("c1");
  });

  it("scoped: ?tab=matrix opens the board, and switching writes ?tab", () => {
    window.history.replaceState(null, "", "/tasks?tab=matrix");

    render(<TaskListContainer scope={{ key: "campaign", id: "c1" }} />);
    expect(screen.getByTestId("matrix")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("task-view-list"));

    expect(screen.getByTestId("tasks-list")).toBeInTheDocument();
    expect(new URLSearchParams(window.location.search).get("tab")).toBe("list");
  });

  it("user: shows assigned, created and matrix", () => {
    render(<TaskListContainer user={{ id: "u1" } as any} />);

    expect(screen.getByTestId("task-view-assigned")).toBeInTheDocument();
    expect(screen.getByTestId("task-view-created")).toBeInTheDocument();
    expect(screen.getByTestId("task-view-matrix")).toBeInTheDocument();
    expect(screen.queryByTestId("task-view-list")).not.toBeInTheDocument();
    expect(screen.getByTestId("tasks-list").getAttribute("data-type")).toBe("assigned");

    fireEvent.click(screen.getByTestId("task-view-created"));

    expect(screen.getByTestId("tasks-list").getAttribute("data-type")).toBe("created");
  });

  it("without read permission nothing renders", () => {
    mocks.canRead = false;

    const { container } = render(<TaskListContainer scope={{ key: "campaign", id: "c1" }} />);

    expect(container).toBeEmptyDOMElement();
  });
});
