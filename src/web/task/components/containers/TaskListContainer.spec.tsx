import type { UserInterface } from "@carlonicora/nextjs-jsonapi/core";
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ canRead: true }));

// next/navigation is deliberately NOT mocked: the container reads ?tab= from window.location,
// so a useSearchParams call (which needs a <Suspense> above it) would throw here.

// The list and the board have their own specs; here they only show which one is mounted.
vi.mock("../lists/TasksList", () => ({
  TasksList: (p: any) => (
    <div
      data-testid="tasks-list"
      data-type={p.type ?? ""}
      data-scope={p.scope?.id ?? ""}
      data-full-width={String(!!p.fullWidth)}
    >
      {p.headerControl}
    </div>
  ),
}));
vi.mock("../EisenhowerMatrixBoard", () => ({
  EisenhowerMatrixBoardTab: (p: any) => <div data-testid="matrix">{p.headerControl}</div>,
}));

vi.mock("../timeline/TaskTimeline", () => ({
  TaskTimelineTab: (p: any) => (
    <div data-testid="timeline" data-scope={p.scope?.id ?? ""} data-user={p.user?.id ?? ""}>
      {p.headerControl}
    </div>
  ),
}));

vi.mock("@carlonicora/nextjs-jsonapi/components", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@carlonicora/nextjs-jsonapi/components")>();
  return { ...actual, RoundPageContainer: ({ children, testId }: any) => <div data-testid={testId}>{children}</div> };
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

import { configureTodos } from "../../../config/todos.config";
import { TaskListContainer } from "./TaskListContainer";

const user = { id: "u1" } as unknown as UserInterface;

describe("TaskListContainer", () => {
  let initialAddress: string;

  beforeEach(() => {
    initialAddress = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    mocks.canRead = true;
    vi.stubGlobal(Symbol.for("nja-todos.config") as unknown as string, undefined);
    configureTodos({ relationships: [], timeline: true });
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
    render(<TaskListContainer user={user} />);

    expect(screen.getByTestId("task-view-assigned")).toBeInTheDocument();
    expect(screen.getByTestId("task-view-created")).toBeInTheDocument();
    expect(screen.getByTestId("task-view-matrix")).toBeInTheDocument();
    expect(screen.queryByTestId("task-view-list")).not.toBeInTheDocument();
    expect(screen.getByTestId("tasks-list").getAttribute("data-type")).toBe("assigned");

    fireEvent.click(screen.getByTestId("task-view-created"));

    expect(screen.getByTestId("tasks-list").getAttribute("data-type")).toBe("created");
  });

  it("embedded: renders no page container and switches the view with ?tasksView=, leaving ?tab= alone", () => {
    window.history.replaceState(null, "", "/orders/o1?tab=matrix&section=tasks");

    render(<TaskListContainer scope={{ key: "order", id: "o1" }} embedded />);

    // The page's own ?tab= does not choose the view.
    expect(screen.getByTestId("task-list-embedded")).toContainElement(screen.getByTestId("tasks-list"));
    expect(screen.queryByTestId("page-task-list")).not.toBeInTheDocument();
    expect(screen.getByTestId("tasks-list").getAttribute("data-full-width")).toBe("false");

    fireEvent.click(screen.getByTestId("task-view-matrix"));

    expect(screen.getByTestId("matrix")).toBeInTheDocument();
    expect(window.location.search).toBe("?tab=matrix&section=tasks&tasksView=matrix");

    fireEvent.click(screen.getByTestId("task-view-list"));

    expect(window.location.search).toBe("?tab=matrix&section=tasks&tasksView=list");
  });

  it("embedded: ?tasksView=matrix opens the board", () => {
    window.history.replaceState(null, "", "/orders/o1?section=tasks&tasksView=matrix");

    render(<TaskListContainer scope={{ key: "order", id: "o1" }} embedded />);

    expect(screen.getByTestId("matrix")).toBeInTheDocument();
  });

  it.each([
    ["user", { user }, ["assigned", "created", "matrix", "timeline"]],
    ["scoped", { scope: { key: "campaign", id: "c1" } }, ["list", "matrix", "timeline"]],
  ])("%s: the timeline is the last view", (_name, props, modes) => {
    render(<TaskListContainer {...props} />);

    const entries = screen.getAllByTestId(/^task-view-/).map((entry) => entry.getAttribute("data-testid"));
    expect(entries).toEqual(modes.map((mode) => `task-view-${mode}`));
  });

  it.each([
    ["user", { user }, ["assigned", "created", "matrix"]],
    ["scoped", { scope: { key: "campaign", id: "c1" } }, ["list", "matrix"]],
  ])(
    "%s: without the timeline option there is no such view, and its address opens the first one",
    (_name, props, modes) => {
      configureTodos({ relationships: [] });
      window.history.replaceState(null, "", "/tasks?tab=timeline");
      render(<TaskListContainer {...props} />);

      const entries = screen.getAllByTestId(/^task-view-/).map((entry) => entry.getAttribute("data-testid"));
      expect(entries).toEqual(modes.map((mode) => `task-view-${mode}`));
      expect(screen.queryByTestId("timeline")).not.toBeInTheDocument();
      expect(screen.getByTestId("tasks-list")).toBeInTheDocument();
    },
  );

  it("scoped: ?tab=timeline opens the timeline with the scope and the switcher", () => {
    window.history.replaceState(null, "", "/tasks?tab=timeline");

    render(<TaskListContainer scope={{ key: "campaign", id: "c1" }} />);

    const timeline = screen.getByTestId("timeline");
    expect(timeline.getAttribute("data-scope")).toBe("c1");
    expect(timeline).toContainElement(screen.getByTestId("task-view-timeline"));
    expect(screen.queryByTestId("tasks-list")).not.toBeInTheDocument();
  });

  it("user: switching to the timeline passes the user and writes ?tab", () => {
    render(<TaskListContainer user={user} />);

    fireEvent.click(screen.getByTestId("task-view-timeline"));

    expect(screen.getByTestId("timeline").getAttribute("data-user")).toBe("u1");
    expect(new URLSearchParams(window.location.search).get("tab")).toBe("timeline");
  });

  it("embedded: ?tasksView=timeline opens the timeline, and switching writes ?tasksView", () => {
    window.history.replaceState(null, "", "/orders/o1?section=tasks&tasksView=timeline");

    render(<TaskListContainer scope={{ key: "order", id: "o1" }} embedded />);
    expect(screen.getByTestId("timeline").getAttribute("data-scope")).toBe("o1");

    fireEvent.click(screen.getByTestId("task-view-list"));
    fireEvent.click(screen.getByTestId("task-view-timeline"));

    expect(window.location.search).toBe("?section=tasks&tasksView=timeline");
  });

  it("without read permission nothing renders", () => {
    mocks.canRead = false;

    const { container } = render(<TaskListContainer scope={{ key: "campaign", id: "c1" }} />);

    expect(container).toBeEmptyDOMElement();
  });
});
