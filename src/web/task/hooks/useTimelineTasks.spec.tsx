import type { UserInterface } from "@carlonicora/nextjs-jsonapi/core";
import { act, renderHook, waitFor } from "@testing-library/react";
import { Activity, StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findMany: vi.fn(),
  findManyByUser: vi.fn(),
  findManyByRelated: vi.fn(),
  errorToast: vi.fn(),
}));

vi.mock("../data/TaskService", () => ({
  TaskService: {
    findMany: mocks.findMany,
    findManyByUser: mocks.findManyByUser,
    findManyByRelated: mocks.findManyByRelated,
  },
}));

vi.mock(
  "@carlonicora/nextjs-jsonapi/components",
  () => new Proxy({ errorToast: mocks.errorToast, then: undefined }, { has: () => true }),
);

import type { TaskInterface } from "../data/TaskInterface";
import { useTimelineTasks } from "./useTimelineTasks";

const NOW = new Date(2026, 11, 7, 10, 0);
const user = { id: "u1" } as unknown as UserInterface;

const makeTask = (id: string, values: Partial<Record<keyof TaskInterface, unknown>> = {}) =>
  ({ id, name: id, completed: false, ...values }) as unknown as TaskInterface;

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });
  return { promise, resolve, reject };
}

const lastParams = () => mocks.findManyByUser.mock.calls.at(-1)?.[0];

/** The hook on the user's page, its first load answered with `tasks`. */
async function renderLoaded(tasks: TaskInterface[] = []) {
  mocks.findManyByUser.mockResolvedValueOnce(tasks);
  const view = renderHook(() => useTimelineTasks({ user, now: NOW }));
  await waitFor(() => expect(view.result.current.loaded).toBe(true));
  return view;
}

/** The next load stays open until the test answers it. */
function nextLoad() {
  const load = deferred<TaskInterface[]>();
  mocks.findManyByUser.mockReturnValueOnce(load.promise);
  return load;
}

describe("useTimelineTasks", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"], now: NOW });
    for (const mock of Object.values(mocks)) mock.mockReset();
    mocks.findMany.mockResolvedValue([]);
    mocks.findManyByUser.mockResolvedValue([]);
    mocks.findManyByRelated.mockResolvedValue([]);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe("what a load asks", () => {
    it("reads the user's assigned tasks over the default six weeks, open ones only", async () => {
      await renderLoaded();

      expect(mocks.findManyByUser).toHaveBeenCalledTimes(1);
      expect(lastParams()).toEqual({
        userId: "u1",
        creator: undefined,
        fetchAll: true,
        windowFrom: new Date(2026, 11, 4),
        windowTo: new Date(2027, 0, 14),
      });
      expect(lastParams().completedFilter).toBeUndefined();
    });

    it("reads a record's tasks with a scope, every task with neither", async () => {
      const scoped = renderHook(() => useTimelineTasks({ scope: { key: "order", id: "o1" }, now: NOW }));
      await waitFor(() => expect(scoped.result.current.loaded).toBe(true));
      expect(mocks.findManyByRelated).toHaveBeenCalledWith(
        expect.objectContaining({ key: "order", id: "o1", fetchAll: true }),
      );

      const plain = renderHook(() => useTimelineTasks({ now: NOW }));
      await waitFor(() => expect(plain.result.current.loaded).toBe(true));
      expect(mocks.findMany).toHaveBeenCalledWith(expect.objectContaining({ fetchAll: true }));
    });

    it("asks for every task with hide done off", async () => {
      const { result } = await renderLoaded();
      await act(async () => result.current.setHideDone(false));

      expect(result.current.hideDone).toBe(false);
      expect(lastParams()).toMatchObject({ completedFilter: "all" });
    });

    it("moves both dates in one call", async () => {
      const { result } = await renderLoaded();
      await act(async () => result.current.move(1));

      expect(mocks.findManyByUser).toHaveBeenCalledTimes(2);
      expect(lastParams()).toMatchObject({ windowFrom: new Date(2027, 0, 1), windowTo: new Date(2027, 1, 11) });
    });

    it("keeps the first day when the zoom changes", async () => {
      const { result } = await renderLoaded();
      await act(async () => result.current.setZoom("month"));

      expect(result.current.zoom).toBe("month");
      expect(result.current.window).toEqual({ start: new Date(2026, 11, 4), days: 182 });
      expect(lastParams()).toMatchObject({
        windowFrom: new Date(2026, 11, 4),
        windowTo: new Date(2026, 11, 4 + 181),
      });
    });

    it("searches and filters by priority through the retriever", async () => {
      const { result } = await renderLoaded();

      await act(async () => result.current.retriever.search("x"));
      expect(lastParams()).toMatchObject({ search: "x" });
      expect(result.current.search).toBe("x");
      expect(result.current.retriever.isSearch).toBe(true);

      await act(async () => result.current.retriever.addAdditionalParameter("filterPriority", "high"));
      expect(lastParams()).toMatchObject({ search: "x", filterPriority: "high" });
      expect(result.current.filterPriority).toBe("high");

      await act(async () => result.current.retriever.removeAdditionalParameter("filterPriority"));
      expect(lastParams().filterPriority).toBeUndefined();
      expect(result.current.filterPriority).toBeUndefined();
    });

    it("ignores any other retriever parameter", async () => {
      const { result } = await renderLoaded();
      await act(async () => {
        result.current.retriever.addAdditionalParameter("completedFilter", "completed");
        result.current.retriever.removeAdditionalParameter("completedFilter");
      });

      expect(mocks.findManyByUser).toHaveBeenCalledTimes(1);
    });
  });

  describe("loading and failing", () => {
    it("keeps the previous answer while a later load runs", async () => {
      const { result } = await renderLoaded([makeTask("t1")]);
      const load = nextLoad();
      act(() => result.current.move(1));

      expect(result.current.loading).toBe(true);
      expect(result.current.tasks.map((task) => task.id)).toEqual(["t1"]);

      await act(async () => load.resolve([makeTask("t2")]));
      expect(result.current.loading).toBe(false);
      expect(result.current.tasks.map((task) => task.id)).toEqual(["t2"]);
    });

    it.each([
      ["the window", (timeline: ReturnType<typeof useTimelineTasks>) => timeline.move(1)],
      ["the zoom", (timeline: ReturnType<typeof useTimelineTasks>) => timeline.setZoom("day")],
      ["hide done", (timeline: ReturnType<typeof useTimelineTasks>) => timeline.setHideDone(false)],
      ["the search", (timeline: ReturnType<typeof useTimelineTasks>) => void timeline.retriever.search("x")],
      [
        "the priorities",
        (timeline: ReturnType<typeof useTimelineTasks>) =>
          timeline.retriever.addAdditionalParameter("filterPriority", "high"),
      ],
    ])("returns %s, the day and the tasks to what they were when the load fails", async (_name, change) => {
      const { result } = await renderLoaded([makeTask("t1")]);
      const before = result.current;
      vi.setSystemTime(new Date(2026, 11, 8, 0, 5));
      mocks.findManyByUser.mockRejectedValueOnce(new Error("down"));
      await act(async () => change(result.current));

      expect(mocks.errorToast).toHaveBeenCalledWith(expect.objectContaining({ title: "task.timeline.load_error" }));
      const { window, zoom, hideDone, search, filterPriority, now, tasks, loading } = result.current;
      expect({ window, zoom, hideDone, search, filterPriority, now, tasks }).toEqual({
        window: before.window,
        zoom: before.zoom,
        hideDone: before.hideDone,
        search: before.search,
        filterPriority: before.filterPriority,
        now: before.now,
        tasks: before.tasks,
      });
      expect(loading).toBe(false);
    });

    it("leaves an empty, unloaded view when the first load fails", async () => {
      mocks.findManyByUser.mockRejectedValueOnce(new Error("down"));
      const { result } = renderHook(() => useTimelineTasks({ user, now: NOW }));
      await waitFor(() => expect(mocks.errorToast).toHaveBeenCalled());

      expect(result.current.tasks).toEqual([]);
      expect(result.current.loaded).toBe(false);
      expect(result.current.loading).toBe(false);
    });

    it("reads the day again on each load, and Today centres on it", async () => {
      const { result } = await renderLoaded();
      expect(result.current.now).toEqual(NOW);

      vi.setSystemTime(new Date(2026, 11, 8, 0, 5));
      expect(result.current.now).toEqual(NOW);
      await act(async () => result.current.move(1));
      expect(result.current.now).toEqual(new Date(2026, 11, 8, 0, 5));

      await act(async () => result.current.goToday());
      expect(result.current.window.start).toEqual(new Date(2026, 11, 5));
    });

    it("returns to the day of the last load when midnight has passed since", async () => {
      const { result } = await renderLoaded();
      vi.setSystemTime(new Date(2026, 11, 8, 0, 5));
      await act(async () => result.current.goToday());
      expect(result.current.window.start).toEqual(new Date(2026, 11, 4));
    });

    it("applies only the last of two loads", async () => {
      const { result } = await renderLoaded();
      const first = nextLoad();
      const second = nextLoad();
      act(() => result.current.move(1));
      act(() => result.current.move(1));

      await act(async () => second.resolve([makeTask("second")]));
      await act(async () => first.resolve([makeTask("first")]));

      expect(result.current.tasks.map((task) => task.id)).toEqual(["second"]);
      expect(result.current.window.start).toEqual(new Date(2027, 0, 29));
    });

    it("returns to the last applied answer when the load that replaced another one fails", async () => {
      const { result } = await renderLoaded([makeTask("t1")]);
      const { window, now } = result.current;
      const search = nextLoad();
      const move = nextLoad();
      act(() => void result.current.retriever.search("x"));
      act(() => result.current.move(1));

      await act(async () => move.reject(new Error("down")));
      await act(async () => search.resolve([makeTask("found")]));

      expect(result.current.search).toBe("");
      expect(result.current.window).toEqual(window);
      expect(result.current.now).toEqual(now);
      expect(result.current.tasks.map((task) => task.id)).toEqual(["t1"]);
    });

    it("reloads when a kept-alive page is shown again", async () => {
      const page = { mode: "visible" as "visible" | "hidden" };
      const { result, rerender } = renderHook(() => useTimelineTasks({ user, now: NOW }), {
        wrapper: ({ children }) => <Activity mode={page.mode}>{children}</Activity>,
      });
      await waitFor(() => expect(result.current.loaded).toBe(true));
      expect(mocks.findManyByUser).toHaveBeenCalledTimes(1);

      page.mode = "hidden";
      rerender();
      expect(mocks.findManyByUser).toHaveBeenCalledTimes(1);

      page.mode = "visible";
      await act(async () => rerender());
      expect(mocks.findManyByUser).toHaveBeenCalledTimes(2);
    });

    it("asks once when the mount effect runs twice before the first answer", async () => {
      const load = nextLoad();
      const { result } = renderHook(() => useTimelineTasks({ user, now: NOW }), { wrapper: StrictMode });
      await act(async () => load.resolve([makeTask("t1")]));

      expect(mocks.findManyByUser).toHaveBeenCalledTimes(1);
      expect(result.current.tasks.map((task) => task.id)).toEqual(["t1"]);
    });
  });

  describe("during a drag", () => {
    it("holds an answer until the drag ends", async () => {
      const { result } = await renderLoaded([makeTask("t1")]);
      const load = nextLoad();
      act(() => result.current.setPressed(true));
      act(() => void result.current.reload());
      const { window } = result.current;
      await act(async () => load.resolve([makeTask("t2")]));

      expect(result.current.tasks.map((task) => task.id)).toEqual(["t1"]);
      expect(result.current.window).toEqual(window);
      expect(result.current.loading).toBe(true);

      act(() => result.current.setPressed(false));
      expect(result.current.tasks.map((task) => task.id)).toEqual(["t2"]);
      expect(result.current.loading).toBe(false);
    });

    it("holds a failure until the drag ends", async () => {
      const { result } = await renderLoaded([makeTask("t1")]);
      const load = nextLoad();
      act(() => result.current.move(1));
      act(() => result.current.setPressed(true));
      await act(async () => load.reject(new Error("down")));

      expect(mocks.errorToast).not.toHaveBeenCalled();
      expect(result.current.window.start).toEqual(new Date(2027, 0, 1));

      act(() => result.current.setPressed(false));
      expect(mocks.errorToast).toHaveBeenCalledTimes(1);
      expect(result.current.window.start).toEqual(new Date(2026, 11, 4));
      expect(result.current.tasks.map((task) => task.id)).toEqual(["t1"]);
    });
  });

  describe("save", () => {
    it("shows the change at once, locks the task, then holds the saved task", async () => {
      const { result } = await renderLoaded([makeTask("t1", { name: "Old" }), makeTask("t2")]);
      const run = deferred<TaskInterface | undefined>();
      act(
        () =>
          void result.current.save({
            task: result.current.tasks[0],
            optimistic: () => makeTask("t1", { name: "Dragged" }),
            run: () => run.promise,
          }),
      );

      expect(result.current.tasks.map((task) => task.name)).toEqual(["Dragged", "t2"]);
      expect(result.current.isSaving("t1")).toBe(true);
      expect(result.current.isSaving("t2")).toBe(false);

      await act(async () => run.resolve(makeTask("t1", { name: "Saved" })));
      expect(result.current.tasks.map((task) => task.name)).toEqual(["Saved", "t2"]);
      expect(result.current.isSaving("t1")).toBe(false);
      expect(mocks.findManyByUser).toHaveBeenCalledTimes(1);
    });

    it("removes the task at once and puts it back when the save fails", async () => {
      const { result } = await renderLoaded([makeTask("t1")]);
      const before = result.current.tasks;
      const run = deferred<TaskInterface | undefined>();
      act(() => void result.current.save({ task: before[0], optimistic: () => undefined, run: () => run.promise }));
      expect(result.current.tasks).toEqual([]);

      await act(async () => run.reject({ status: 400 }));
      expect(result.current.tasks).toEqual(before);
      expect(mocks.errorToast).toHaveBeenCalledWith(expect.objectContaining({ title: "task.errors.save" }));
      expect(mocks.findManyByUser).toHaveBeenCalledTimes(1);
    });

    it("keeps a task completed with hide done on out of the view, also after an older load answers", async () => {
      const { result } = await renderLoaded([makeTask("t1"), makeTask("t2")]);
      const load = nextLoad();
      act(() => void result.current.reload());
      await act(async () =>
        result.current.save({
          task: result.current.tasks[0],
          optimistic: () => undefined,
          run: async () => makeTask("t1", { completed: true }),
        }),
      );
      expect(result.current.tasks.map((task) => task.id)).toEqual(["t2"]);

      await act(async () => load.resolve([makeTask("t1"), makeTask("t2")]));
      expect(result.current.tasks.map((task) => task.id)).toEqual(["t2"]);
    });

    it("keeps a task completed with hide done on when the view that is loading shows done tasks", async () => {
      const { result } = await renderLoaded([makeTask("t1")]);
      const run = deferred<TaskInterface | undefined>();
      act(
        () =>
          void result.current.save({
            task: result.current.tasks[0],
            optimistic: () => undefined,
            run: () => run.promise,
          }),
      );
      const load = nextLoad();
      act(() => result.current.setHideDone(false));
      await act(async () => run.resolve(makeTask("t1", { completed: true })));
      await act(async () => load.resolve([makeTask("t1")]));

      expect(result.current.tasks.map((task) => [task.id, task.completed])).toEqual([["t1", true]]);
    });

    it("shows the newer answer's task when a save fails after it", async () => {
      const { result } = await renderLoaded([makeTask("t1"), makeTask("t2")]);
      const [first, second] = [deferred<undefined>(), deferred<undefined>()];
      act(() => {
        const [t1, t2] = result.current.tasks;
        void result.current.save({
          task: t1,
          optimistic: () => makeTask("t1", { name: "A" }),
          run: () => first.promise,
        });
        void result.current.save({
          task: t2,
          optimistic: () => makeTask("t2", { name: "B" }),
          run: () => second.promise,
        });
      });
      mocks.findManyByUser.mockResolvedValueOnce([makeTask("t1", { name: "Newer" })]);
      await act(async () => result.current.move(1));
      expect(result.current.tasks.map((task) => task.name)).toEqual(["A", "B"]);

      await act(async () => {
        first.reject({ status: 500 });
        second.reject({ status: 500 });
      });
      expect(result.current.tasks.map((task) => task.name)).toEqual(["Newer"]);
    });

    it("keeps a saved task that the newer answer does not hold", async () => {
      const { result } = await renderLoaded([makeTask("t1")]);
      const run = deferred<TaskInterface | undefined>();
      act(
        () =>
          void result.current.save({
            task: result.current.tasks[0],
            optimistic: (task) => task,
            run: () => run.promise,
          }),
      );
      await act(async () => result.current.move(1));
      expect(result.current.tasks.map((task) => task.id)).toEqual(["t1"]);

      await act(async () => run.resolve(makeTask("t1", { name: "Saved" })));
      expect(result.current.tasks.map((task) => task.name)).toEqual(["Saved"]);
    });

    it.each(["before", "after"])(
      "leaves a saved task out of a search that does not hold it, answered %s the save ends",
      async (order) => {
        const { result } = await renderLoaded([makeTask("t1")]);
        const run = deferred<TaskInterface | undefined>();
        const load = nextLoad();
        act(() => {
          const [task] = result.current.tasks;
          void result.current.save({ task, optimistic: (current) => current, run: () => run.promise });
        });
        act(() => void result.current.retriever.search("roof"));

        const answer = () => act(async () => load.resolve([makeTask("t2")]));
        const saved = () => act(async () => run.resolve(makeTask("t1", { name: "Saved" })));
        await (order === "before" ? answer() : saved());
        await (order === "before" ? saved() : answer());
        expect(result.current.tasks.map((task) => task.id)).toEqual(["t2"]);
      },
    );

    it("reloads once, with a toast, when the task is gone", async () => {
      const { result } = await renderLoaded([makeTask("t1")]);
      await act(async () =>
        result.current.save({ task: result.current.tasks[0], run: () => Promise.reject({ status: 404 }) }),
      );

      expect(mocks.errorToast).toHaveBeenCalledTimes(1);
      expect(mocks.findManyByUser).toHaveBeenCalledTimes(2);
      expect(result.current.tasks).toEqual([]);
    });

    it("reloads once, with a toast, when the save answers no task", async () => {
      const { result } = await renderLoaded([makeTask("t1")]);
      await act(async () => result.current.save({ task: result.current.tasks[0], run: async () => undefined }));

      expect(mocks.errorToast).toHaveBeenCalledTimes(1);
      expect(mocks.errorToast).toHaveBeenCalledWith({ title: "task.errors.save", error: "task.messages.not_found" });
      expect(mocks.findManyByUser).toHaveBeenCalledTimes(2);
    });

    it("never overwrites a task saved after the load started", async () => {
      const { result } = await renderLoaded([makeTask("t1"), makeTask("t2")]);
      const load = nextLoad();
      act(() => void result.current.reload());
      const running = deferred<TaskInterface | undefined>();
      await act(async () => {
        const [t1, t2] = result.current.tasks;
        void result.current.save({
          task: t2,
          optimistic: () => makeTask("t2", { name: "Saving" }),
          run: () => running.promise,
        });
        await result.current.save({ task: t1, run: async () => makeTask("t1", { name: "Saved" }) });
      });
      await act(async () => load.resolve([makeTask("t1", { name: "Stale" }), makeTask("t2", { name: "Stale" })]));

      expect(result.current.tasks.map((task) => task.name)).toEqual(["Saved", "Saving"]);

      // A load that starts after the save is the newer one.
      mocks.findManyByUser.mockResolvedValueOnce([makeTask("t1", { name: "Later" })]);
      await act(async () => result.current.reload());
      expect(result.current.tasks.map((task) => task.name)).toEqual(["Later", "Saving"]);
    });
  });

  it("replaces and removes a task through the retriever", async () => {
    const { result } = await renderLoaded([makeTask("t1"), makeTask("t2")]);
    act(() => result.current.retriever.setRefreshedElement(makeTask("t1", { name: "Fresh" })));
    act(() => result.current.retriever.removeElement(makeTask("t2")));

    expect(result.current.retriever.data?.map((task) => task.name)).toEqual(["Fresh"]);
  });
});
