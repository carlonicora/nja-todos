import type { UserInterface } from "@carlonicora/nextjs-jsonapi/core";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { cloneElement, ReactElement, ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  timeline: {} as Record<string, unknown>,
  useTimelineTasks: vi.fn(),
  patch: vi.fn(),
  toggleComplete: vi.fn(),
  setTaskId: vi.fn(),
  refreshOnClose: vi.fn(),
  hasPermission: vi.fn(() => true),
  search: vi.fn(),
  priority: vi.fn(),
  create: vi.fn(),
  findManyByUser: vi.fn(),
  errorToast: vi.fn(),
  /** The real priority filter is drawn instead of its stub. */
  realFilter: false,
  /** The day the page mounted. */
  mountedNow: new Date(2020, 0, 1),
  width: 0,
}));

vi.mock("../../hooks/useTimelineTasks", () => ({ useTimelineTasks: mocks.useTimelineTasks }));
vi.mock("../../data/TaskService", () => ({
  TaskService: { patch: mocks.patch, toggleComplete: mocks.toggleComplete, findManyByUser: mocks.findManyByUser },
}));
vi.mock("../../contexts/TaskContext", () => ({
  useTaskContext: () => ({ setTaskId: mocks.setTaskId }),
  useRefreshOnTaskEditorClose: mocks.refreshOnClose,
}));
vi.mock("../filters/TaskPriorityFilter", async (importOriginal) => {
  const { TaskPriorityFilter } = await importOriginal<typeof import("../filters/TaskPriorityFilter")>();
  return {
    TaskPriorityFilter: (props: Parameters<typeof TaskPriorityFilter>[0]) => {
      mocks.priority(props);
      return mocks.realFilter ? <TaskPriorityFilter {...props} /> : null;
    },
  };
});
vi.mock("../forms/TaskCreateButton", () => ({
  TaskCreateButton: (props: unknown) => {
    mocks.create(props);
    return null;
  },
}));

vi.mock(
  "@carlonicora/nextjs-jsonapi/contexts",
  () =>
    new Proxy(
      {
        useCurrentUserContext: () => ({ hasPermissionToModule: mocks.hasPermission }),
        useDateFormatter: () => ({ locale: "en-GB", format: (date: Date) => date.toDateString() }),
        useMountedNow: () => mocks.mountedNow,
        then: undefined,
      },
      { has: () => true },
    ),
);

// The tooltip text is rendered in place, so each trigger can be read beside its text.
vi.mock("@carlonicora/nextjs-jsonapi/components", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@carlonicora/nextjs-jsonapi/components")>()),
  errorToast: mocks.errorToast,
  ContentTableSearch: (props: unknown) => {
    mocks.search(props);
    return null;
  },
  Tooltip: ({ children }: { children: ReactNode }) => <div data-testid="tooltip">{children}</div>,
  TooltipTrigger: ({ render: element, children }: { render: ReactElement; children: ReactNode }) =>
    cloneElement(element, {}, children),
  TooltipContent: ({ children }: { children: ReactNode }) => <span role="tooltip">{children}</span>,
}));

vi.mock("@carlonicora/nextjs-jsonapi/core", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@carlonicora/nextjs-jsonapi/core")>()),
  Modules: { Task: { name: "tasks" }, User: { name: "users" } },
}));

import { configureTodos, type TodosWebRelationshipConfig } from "../../../config/todos.config";
import type { TaskInterface } from "../../data/TaskInterface";
import { TaskTimelineTab } from "./TaskTimeline";

const NOW = new Date(2026, 11, 7, 10, 0);
const WINDOW = { start: new Date(2026, 11, 4), days: 42 };
const user = { id: "u1" } as unknown as UserInterface;

const relationship = (key: string, project = true): TodosWebRelationshipConfig => ({
  key,
  module: () => ({ name: `${key}s` }) as never,
  cardinality: "many",
  project,
});

const makeTask = (id: string, values: Record<string, unknown> = {}, links: Record<string, string[]> = {}) =>
  ({
    id,
    name: id,
    completed: false,
    startsAt: new Date(2026, 11, 7, 9, 0),
    endsAt: new Date(2026, 11, 9, 17, 0),
    dueDate: undefined,
    relatedMany: (key: string) => (links[key] ?? []).map((name) => ({ id: name, name })),
    ...values,
  }) as unknown as TaskInterface;

const TASKS = [
  makeTask("loose"),
  makeTask("both", {}, { order: ["ORD-2"], job: ["JOB-1"] }),
  makeTask("first", {}, { order: ["ORD-1"] }),
  makeTask("done", { completed: true }, { order: ["ORD-1"] }),
];

/** The width of the date grid, handed to the component's ResizeObserver. */
function stubWidth(width: number) {
  mocks.width = width;
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(private readonly callback: ResizeObserverCallback) {}
      observe() {
        this.callback(
          [{ contentRect: { width: mocks.width } } as ResizeObserverEntry],
          this as unknown as ResizeObserver,
        );
      }
      unobserve() {}
      disconnect() {}
    },
  );
}

function renderTimeline(values: Record<string, unknown> = {}, props: Parameters<typeof TaskTimelineTab>[0] = { user }) {
  Object.assign(mocks.timeline, values);
  return render(<TaskTimelineTab {...props} />);
}

const bars = (id: string) => screen.queryAllByTestId(`task-timeline-bar-${id}`);
const rowIds = () =>
  screen.queryAllByTestId(/^task-timeline-(row|group)-/).map((element) => element.getAttribute("data-testid"));

function dragBar(id: string, dx: number) {
  fireEvent.pointerDown(bars(id)[0], { pointerId: 1, pointerType: "mouse", button: 0, clientX: 0 });
  fireEvent.pointerMove(window, { pointerId: 1, buttons: 1, clientX: dx });
}
const drop = (dx: number) => fireEvent.pointerUp(window, { pointerId: 1, clientX: dx });

describe("TaskTimelineTab", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  beforeEach(() => {
    for (const mock of Object.values(mocks)) if (vi.isMockFunction(mock)) mock.mockReset();
    mocks.hasPermission.mockReturnValue(true);
    mocks.realFilter = false;
    mocks.mountedNow = new Date(2020, 0, 1);
    mocks.timeline = {
      tasks: TASKS,
      window: WINDOW,
      zoom: "week",
      loaded: true,
      loading: false,
      now: NOW,
      hideDone: true,
      search: "",
      filterPriority: undefined,
      setZoom: vi.fn(),
      move: vi.fn(),
      goToday: vi.fn(),
      setHideDone: vi.fn(),
      reload: vi.fn(),
      setPressed: vi.fn(),
      isSaving: vi.fn(() => false),
      save: vi.fn(),
      retriever: { data: TASKS },
    };
    mocks.useTimelineTasks.mockImplementation(() => mocks.timeline);
    configureTodos({
      relationships: [relationship("order"), relationship("account", false), relationship("job")],
    });
    stubWidth(42 * 25);
  });

  describe("rows", () => {
    it("puts No project first, then each project link with its records by label", () => {
      renderTimeline();

      expect(rowIds()).toEqual([
        "task-timeline-row-none",
        "task-timeline-group-order",
        "task-timeline-row-order-ORD-1",
        "task-timeline-row-order-ORD-2",
        "task-timeline-group-job",
        "task-timeline-row-job-JOB-1",
      ]);
      expect(screen.getByTestId("task-timeline-row-none")).toHaveTextContent("task.timeline.no_project");
      expect(screen.getByTestId("task-timeline-group-order")).toHaveTextContent("entities.orders");
      expect(screen.getByTestId("task-timeline-group-order").closest("h3")).not.toBeNull();
      for (const id of rowIds().filter((id) => id!.includes("-row-")))
        expect(screen.getByTestId(id!)).toHaveTextContent("task.timeline.open");
    });

    it("draws a task in the row of each of its projects", () => {
      renderTimeline();
      expect(bars("both")).toHaveLength(2);
      expect(within(screen.getByTestId("task-timeline-row-order-ORD-2")).getByTestId("task-timeline-bar-both")).toBe(
        bars("both")[0],
      );
      expect(within(screen.getByTestId("task-timeline-row-job-JOB-1")).getByTestId("task-timeline-bar-both")).toBe(
        bars("both")[1],
      );
    });

    it("leaves out a row whose tasks are all outside the dates", () => {
      const past = { startsAt: new Date(2026, 10, 1), endsAt: new Date(2026, 10, 2) };
      renderTimeline({ tasks: [makeTask("t1"), makeTask("t2", past, { order: ["ORD-1"] })] });
      expect(rowIds()).toEqual(["task-timeline-row-none"]);
    });

    it("is one unnamed row without project links", () => {
      configureTodos({ relationships: [relationship("order", false)] });
      renderTimeline();
      expect(rowIds()).toEqual(["task-timeline-row-all"]);
      expect(screen.queryByText("task.timeline.project")).not.toBeInTheDocument();
      expect(screen.queryByTestId("task-timeline-collapse-all")).not.toBeInTheDocument();
    });

    it("is one unnamed row on a project record", () => {
      renderTimeline({}, { scope: { key: "order", id: "ORD-1" } });
      expect(rowIds()).toEqual(["task-timeline-row-all"]);
    });

    it("collapses every group, and a heading opens its own", () => {
      renderTimeline();
      expect(screen.getByTestId("task-timeline-group-order")).toHaveAttribute("aria-expanded", "true");
      expect(screen.getByTestId("task-timeline-group-order")).not.toHaveTextContent("task.timeline.open");

      fireEvent.click(screen.getByTestId("task-timeline-collapse-all"));
      expect(rowIds()).toEqual(["task-timeline-row-none", "task-timeline-group-order", "task-timeline-group-job"]);
      expect(screen.getByTestId("task-timeline-group-order")).toHaveTextContent("task.timeline.open");
      expect(screen.getByTestId("task-timeline-group-order")).toHaveAttribute("aria-expanded", "false");

      fireEvent.click(screen.getByTestId("task-timeline-group-order"));
      expect(rowIds()).toContain("task-timeline-row-order-ORD-1");
      expect(rowIds()).not.toContain("task-timeline-row-job-JOB-1");

      fireEvent.click(screen.getByTestId("task-timeline-expand-all"));
      expect(rowIds()).toContain("task-timeline-row-job-JOB-1");
    });
  });

  describe("empty and loading", () => {
    it("says when no bar is in the dates", () => {
      renderTimeline({ tasks: [] });
      expect(screen.getByTestId("task-timeline-empty")).toHaveTextContent("task.timeline.empty");
    });

    it.each([
      ["while loading", { loading: true }],
      ["before the first answer", { loaded: false }],
    ])("says nothing %s", (_name, values) => {
      renderTimeline({ tasks: [], ...values });
      expect(screen.queryByTestId("task-timeline-empty")).not.toBeInTheDocument();
    });

    it("dims the bars while a load runs", () => {
      renderTimeline({ loading: true });
      expect(screen.getByTestId("task-timeline")).toHaveAttribute("data-loading", "true");
      expect(bars("loose")[0]).toHaveClass("pointer-events-none", "opacity-50");
    });

    it("draws no bar and no empty text before the grid is measured", () => {
      stubWidth(0);
      const { unmount } = renderTimeline();
      expect(bars("loose")).toHaveLength(0);
      unmount();
      renderTimeline({ tasks: [] });
      expect(screen.queryByTestId("task-timeline-empty")).not.toBeInTheDocument();
    });
  });

  describe("dates", () => {
    // jsdom draws nothing: each character counts for 8 px, so "7 Dec" is 40 px wide and its pill 56 px.
    let offsetWidth: ReturnType<typeof vi.spyOn>;
    beforeEach(() => {
      offsetWidth = vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(function (
        this: HTMLElement,
      ) {
        return this.textContent.length * 8;
      });
    });
    afterEach(() => {
      offsetWidth.mockRestore();
    });

    it("tells the first day and the day width on the grid", () => {
      renderTimeline();
      const grid = screen.getByTestId("task-timeline-grid");
      expect(grid).toHaveAttribute("data-window-start", "2026-12-04");
      expect(grid).toHaveAttribute("data-day-width", "25");
    });

    it("marks the day of the last load, not the day the page mounted", () => {
      renderTimeline();
      expect(screen.getByTestId("task-timeline-today-line")).toBeInTheDocument();
      expect(screen.getByTestId("task-timeline-today-pill")).toHaveTextContent("7 Dec");
      expect(mocks.useTimelineTasks).toHaveBeenCalledWith({ scope: undefined, user, now: new Date(2020, 0, 1) });
    });

    it("has no mark when today is outside the dates", () => {
      renderTimeline({ window: { start: new Date(2026, 11, 8), days: 42 } });
      expect(screen.queryByTestId("task-timeline-today-line")).not.toBeInTheDocument();
      expect(screen.queryByTestId("task-timeline-today-pill")).not.toBeInTheDocument();
    });

    it("hides only today's own label at the day zoom", () => {
      stubWidth(14 * 60);
      renderTimeline({ zoom: "day", window: { start: WINDOW.start, days: 14 } });
      expect(screen.getAllByText("7 Dec")).toEqual([screen.getByTestId("task-timeline-today-pill")]);
      expect(screen.getByText("6 Dec")).toBeInTheDocument();
      expect(screen.getByText("8 Dec")).toBeInTheDocument();
    });

    it("hides a label the pill covers, and keeps one that ends before it", () => {
      stubWidth(14 * 50);
      renderTimeline({ zoom: "day", window: { start: WINDOW.start, days: 14 } });
      // The pill is drawn 150..206: "6 Dec" ends at 140 and "8 Dec" starts at 200.
      expect(screen.getByText("6 Dec")).toBeInTheDocument();
      expect(screen.queryByText("8 Dec")).not.toBeInTheDocument();
      expect(screen.getByText("9 Dec")).toBeInTheDocument();
    });

    it.each([
      [4, true], // January starts 112 px away, "December 2026" is 104 px wide
      [3, false], // 84 px away
    ])("at %i px a day, names the first month: %s", (dayWidth, shown) => {
      stubWidth(42 * dayWidth);
      renderTimeline();
      expect(!!screen.queryByText("December 2026")).toBe(shown);
      expect(screen.getByText("January 2027")).toBeInTheDocument();
    });

    it.each([
      [new Date(2026, 11, 22), false], // 1 Jan is 10 days away: 40 px
      [new Date(2026, 11, 12), true], // 20 days away: 80 px
    ])("at the month zoom, with today %s, shows 1 Jan: %s", (now, shown) => {
      stubWidth(182 * 4);
      renderTimeline({ zoom: "month", now, window: { start: WINDOW.start, days: 182 } });
      expect(!!screen.queryByText("1 Jan")).toBe(shown);
    });

    it("keeps the pill inside the grid on the last day", () => {
      renderTimeline({ now: new Date(2027, 0, 14, 9, 0) });
      expect(screen.getByTestId("task-timeline-today-pill").style.insetInlineStart).toBe(`${42 * 25 - 64}px`);
    });
  });

  describe("toolbar", () => {
    it("moves, returns to today, zooms and hides done", () => {
      renderTimeline();
      fireEvent.click(screen.getByTestId("task-timeline-prev"));
      fireEvent.click(screen.getByTestId("task-timeline-next"));
      expect((mocks.timeline.move as ReturnType<typeof vi.fn>).mock.calls).toEqual([[-1], [1]]);
      fireEvent.click(screen.getByTestId("task-timeline-today"));
      expect(mocks.timeline.goToday).toHaveBeenCalledTimes(1);

      expect(screen.getByTestId("task-timeline-zoom-week")).toHaveAttribute("aria-pressed", "true");
      expect(screen.getByTestId("task-timeline-zoom-day")).toHaveAttribute("aria-pressed", "false");
      fireEvent.click(screen.getByTestId("task-timeline-zoom-month"));
      expect(mocks.timeline.setZoom).toHaveBeenCalledWith("month");

      expect(screen.getByTestId("task-timeline-hide-done")).toHaveAttribute("aria-pressed", "true");
      fireEvent.click(screen.getByTestId("task-timeline-hide-done"));
      expect(mocks.timeline.setHideDone).toHaveBeenCalledWith(false);
    });

    it("shows the first and last day", () => {
      renderTimeline();
      expect(screen.getByTestId("task-timeline-range")).toHaveTextContent("Fri Dec 04 2026 – Thu Jan 14 2027");
    });

    it("names every icon button, and says the same in its tooltip", () => {
      renderTimeline();
      const names = {
        "task-timeline-prev": "task.timeline.previous",
        "task-timeline-next": "task.timeline.next",
        "task-timeline-zoom-day": "task.timeline.zoom.day",
        "task-timeline-zoom-week": "task.timeline.zoom.week",
        "task-timeline-zoom-month": "task.timeline.zoom.month",
        "task-timeline-hide-done": "task.timeline.hide_done",
        "task-timeline-collapse-all": "task.timeline.collapse",
        "task-timeline-expand-all": "task.timeline.expand",
      };
      for (const [id, name] of Object.entries(names)) {
        const button = screen.getByTestId(id);
        expect(button).toHaveAttribute("aria-label", name);
        expect(within(button.closest<HTMLElement>("[data-testid=tooltip]")!).getByRole("tooltip")).toHaveTextContent(
          name,
        );
      }
      const texts = screen.getAllByRole("tooltip").map((tooltip) => tooltip.textContent);
      expect(texts).toContain("ui.search.button");
      expect(texts).toContain("task.filter.priority");
    });

    it("gives the search box and the priority filter what the timeline applies", () => {
      renderTimeline({ search: "roof" });
      const { retriever } = mocks.timeline;
      expect(mocks.search).toHaveBeenLastCalledWith({ data: retriever, term: "roof" });
      expect(mocks.priority).toHaveBeenLastCalledWith({ data: retriever, iconOnly: true, value: "" });
    });

    it("shows the view switcher and creates tasks due today", () => {
      renderTimeline({}, { user, headerControl: <span>switcher</span> });
      expect(screen.getByText("switcher")).toBeInTheDocument();

      // Today is the day of the click, not the day of the last load.
      vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 8, 0, 5) });
      const { defaults } = mocks.create.mock.calls.at(-1)![0];
      expect(defaults()).toEqual({ dueDate: new Date(2026, 11, 8) });
    });

    it("reloads when the editor closes", () => {
      renderTimeline();
      expect(mocks.refreshOnClose).toHaveBeenCalledWith(mocks.timeline.reload);
    });
  });

  describe("changing a task", () => {
    const lastSave = () => (mocks.timeline.save as ReturnType<typeof vi.fn>).mock.calls.at(-1)![0];

    it("opens the editor", () => {
      renderTimeline();
      fireEvent.click(bars("loose")[0]);
      expect(mocks.setTaskId).toHaveBeenCalledWith("loose");
    });

    it("completes: gone at once with hide done on, faded with it off", async () => {
      const { unmount } = renderTimeline();
      fireEvent.click(within(bars("loose")[0]).getByTestId("task-timeline-bar-check"));
      expect(lastSave().task).toBe(TASKS[0]);
      expect(lastSave().optimistic(TASKS[0])).toBeUndefined();
      await lastSave().run();
      expect(mocks.toggleComplete).toHaveBeenCalledWith({ taskId: "loose", completed: true });
      unmount();

      renderTimeline({ hideDone: false });
      fireEvent.click(within(bars("both")[0]).getByTestId("task-timeline-bar-check"));
      const copy = lastSave().optimistic(TASKS[1]);
      expect([copy.id, copy.completed, copy.relatedMany("order")]).toEqual([
        "both",
        true,
        [{ id: "ORD-2", name: "ORD-2" }],
      ]);
      expect(TASKS[1].completed).toBe(false);
    });

    it("follows a drag in every row, in place, then saves both ends", async () => {
      renderTimeline({ loading: true });
      const lane = bars("both")[0].style.top;
      dragBar("both", 50);
      expect(mocks.timeline.setPressed).toHaveBeenLastCalledWith(true);
      for (const bar of bars("both")) expect(bar.style.insetInlineStart).toBe("125px");
      expect(bars("both")[0].style.top).toBe(lane);
      expect(bars("loose")[0].style.insetInlineStart).toBe("75px");
      // A load that runs during a drag does not dim the bars.
      expect(bars("loose")[0]).not.toHaveClass("opacity-50");
      expect(screen.getAllByText("9 Dec – 11 Dec")).toHaveLength(2);

      drop(50);
      const startsAt = new Date(2026, 11, 9, 9, 0);
      const endsAt = new Date(2026, 11, 11, 17, 0);
      expect(lastSave().optimistic(TASKS[1])).toMatchObject({ id: "both", startsAt, endsAt });
      await lastSave().run();
      expect(mocks.patch).toHaveBeenCalledWith({ id: "both", startsAt, endsAt });
      expect(mocks.timeline.setPressed).toHaveBeenLastCalledWith(false);

      // The click that ends a drag does not open the editor; the next one does.
      fireEvent.click(bars("both")[0]);
      expect(mocks.setTaskId).not.toHaveBeenCalled();
      fireEvent.click(bars("both")[0]);
      expect(mocks.setTaskId).toHaveBeenCalledWith("both");
    });

    it("saves the due date of a chip", async () => {
      const chip = makeTask("chip", { startsAt: undefined, endsAt: undefined, dueDate: new Date("2026-12-10") });
      renderTimeline({ tasks: [chip] });
      dragBar("chip", 25);
      expect(screen.getByText("11 Dec")).toBeInTheDocument();
      drop(25);

      expect(lastSave().optimistic(chip).dueDate).toEqual(new Date("2026-12-11"));
      await lastSave().run();
      expect(mocks.patch).toHaveBeenCalledWith({ id: "chip", dueDate: new Date(2026, 11, 11) });
    });

    it("sends nothing when the drag is cancelled", () => {
      renderTimeline();
      dragBar("loose", 50);
      act(() => void fireEvent.keyDown(window, { key: "Escape" }));
      expect(bars("loose")[0].style.insetInlineStart).toBe("75px");
      drop(50);
      expect(mocks.timeline.save).not.toHaveBeenCalled();
    });

    it("asks for Update on each task, and locks the ones being saved", () => {
      mocks.hasPermission.mockImplementation((...args: unknown[]) => (args[0] as { data: unknown }).data !== TASKS[0]);
      renderTimeline({ isSaving: (id: string) => id === "first" });
      expect(within(bars("loose")[0]).queryByTestId("task-timeline-bar-check")).toBeNull();
      expect(within(bars("both")[0]).getByTestId("task-timeline-bar-check")).toBeInTheDocument();
      expect(within(bars("first")[0]).getByTestId("task-timeline-bar-check")).toHaveAttribute("aria-disabled", "true");
      expect(mocks.hasPermission).toHaveBeenCalledWith({
        module: { name: "tasks" },
        action: "update",
        data: TASKS[0],
      });
    });
  });

  describe("with its real data", () => {
    beforeEach(async () => {
      const { useTimelineTasks } =
        await vi.importActual<typeof import("../../hooks/useTimelineTasks")>("../../hooks/useTimelineTasks");
      mocks.useTimelineTasks.mockImplementation(useTimelineTasks);
      vi.useFakeTimers({ toFake: ["Date"], now: NOW });
      mocks.mountedNow = NOW;
      mocks.findManyByUser.mockResolvedValue([makeTask("loose")]);
    });
    it("puts a dragged bar back, with a toast, when the save fails", async () => {
      renderTimeline();
      const from = (await screen.findByTestId("task-timeline-bar-loose")).style.insetInlineStart;
      let fail!: (error: unknown) => void;
      mocks.patch.mockReturnValue(new Promise((_, reject) => (fail = reject)));

      dragBar("loose", 50);
      drop(50);
      expect(bars("loose")[0]).toHaveAttribute("data-start-day", "2026-12-09");
      expect(bars("loose")[0].style.insetInlineStart).not.toBe(from);

      await act(async () => fail({ status: 500 }));
      expect(bars("loose")[0]).toHaveAttribute("data-start-day", "2026-12-07");
      expect(bars("loose")[0].style.insetInlineStart).toBe(from);
      expect(mocks.errorToast).toHaveBeenCalledTimes(1);
    });

    it("asks for the ticked priorities, and counts them on the button", async () => {
      mocks.realFilter = true;
      renderTimeline();
      await screen.findByTestId("task-timeline-bar-loose");
      mocks.findManyByUser.mockResolvedValue([makeTask("urgent")]);

      fireEvent.click(screen.getByTestId("task-filter-priority"));
      const [first] = await within(await screen.findByRole("dialog")).findAllByRole("checkbox");
      await act(async () => void fireEvent.click(first));

      expect(mocks.findManyByUser.mock.calls.at(-1)![0]).toMatchObject({ filterPriority: expect.any(String) });
      expect(await screen.findByTestId("task-timeline-bar-urgent")).toBeInTheDocument();
      expect(bars("loose")).toHaveLength(0);
      expect(screen.getByTestId("task-filter-priority-count")).toHaveTextContent("1");
    });
  });
});
