"use client";

import type { DataListRetriever } from "@carlonicora/nextjs-jsonapi/client";
import { errorToast } from "@carlonicora/nextjs-jsonapi/components";
import type { UserInterface } from "@carlonicora/nextjs-jsonapi/core";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { TaskScope } from "../../config/todos.config";
import { isTaskGoneError } from "../../utils/isNotFoundError";
import type { TaskInterface } from "../data/TaskInterface";
import { TaskListParams, TaskService } from "../data/TaskService";
import {
  moveWindow,
  TimelineWindow,
  TimelineZoom,
  todayWindow,
  windowLastDay,
  zoomWindow,
} from "../timeline/timelineWindow";

export type TimelineTasks = {
  /** The last answer, with local saves applied. */
  tasks: TaskInterface[];
  window: TimelineWindow;
  zoom: TimelineZoom;
  /** A first answer has arrived. */
  loaded: boolean;
  /** A load is running. */
  loading: boolean;
  /** The time of the last load: today's line, the overdue dots and "Today" use it. */
  now: Date;
  hideDone: boolean;
  search: string;
  /** Comma-separated priorities. */
  filterPriority: string | undefined;
  setZoom: (zoom: TimelineZoom) => void;
  move: (direction: -1 | 1) => void;
  goToday: () => void;
  setHideDone: (value: boolean) => void;
  reload: () => Promise<void>;
  /** A bar is pressed or dragged. While true, a load's answer or failure is held and applied when it turns false. */
  setPressed: (active: boolean) => void;
  isSaving: (taskId: string) => boolean;
  /** Runs one save on one task: locks it, applies `optimistic` at once, then the saved task, or restores it. */
  save: (params: {
    task: TaskInterface;
    optimistic?: (task: TaskInterface) => TaskInterface | undefined;
    run: () => Promise<TaskInterface | undefined>;
  }) => Promise<void>;
  /** For the shared search box and the priority filter. */
  retriever: DataListRetriever<TaskInterface>;
};

type TimelineRequest = {
  window: TimelineWindow;
  zoom: TimelineZoom;
  hideDone: boolean;
  search: string;
  filterPriority: string | undefined;
  now: Date;
};

type TimelineSource = { scope?: TaskScope; user?: UserInterface };

type TimelineData = {
  /** The last server answer, with the finished saves written into it. */
  base: TaskInterface[];
  /** What a task with a running save looks like meanwhile. */
  overrides: ReadonlyMap<string, TaskInterface | "removed">;
  saving: ReadonlySet<string>;
  /** The finished saves that no later load has read yet, and when each one finished (sequence, not clock). */
  saved: ReadonlyMap<string, SavedTask>;
};

/** `filter` is the search and the priorities the task was shown under when its save started. */
type SavedTask = { at: number; task: TaskInterface; filter: string };

const filterOf = ({ search, filterPriority }: TimelineRequest): string => JSON.stringify([search, filterPriority]);

const EMPTY_DATA: TimelineData = { base: [], overrides: new Map(), saving: new Set(), saved: new Map() };

function replaceOrAppend(tasks: TaskInterface[], task: TaskInterface): TaskInterface[] {
  return tasks.some(({ id }) => id === task.id)
    ? tasks.map((current) => (current.id === task.id ? task : current))
    : [...tasks, task];
}

/** The saved task in the place of its copy. One the list does not hold is added only under the search and the
 *  priorities it was shown with: a drag can bring it into the new dates, never into another search. */
function writeSaved(tasks: TaskInterface[], saved: SavedTask, filter: string): TaskInterface[] {
  if (saved.filter !== filter && !tasks.some(({ id }) => id === saved.task.id)) return tasks;
  return replaceOrAppend(tasks, saved.task);
}

/** A save that finished after the load started is newer than the answer; an older one the answer has read. */
function applyAnswer(data: TimelineData, answer: TaskInterface[], startedAt: number, filter: string): TimelineData {
  const saved = new Map([...data.saved].filter(([, { at }]) => at > startedAt));
  const base = [...saved.values()].reduce((tasks, entry) => writeSaved(tasks, entry, filter), answer);
  return { ...data, base, saved };
}

function startSave(data: TimelineData, id: string, override: TaskInterface | "removed" | undefined): TimelineData {
  return {
    ...data,
    saving: new Set(data.saving).add(id),
    overrides: override ? new Map(data.overrides).set(id, override) : data.overrides,
  };
}

/** Without `result` (the save failed, or answered no task) the task shows again as `base` holds it. */
function endSave(data: TimelineData, id: string, result?: SavedTask, filter?: string): TimelineData {
  const saving = new Set(data.saving);
  saving.delete(id);
  const overrides = new Map(data.overrides);
  overrides.delete(id);
  if (!result) return { ...data, saving, overrides };
  return {
    saving,
    overrides,
    base: writeSaved(data.base, result, filter ?? result.filter),
    saved: new Map(data.saved).set(id, result),
  };
}

function visibleTasks({ base, overrides, saved }: TimelineData, hideDone: boolean): TaskInterface[] {
  const ids = new Set(base.map(({ id }) => id));
  const tasks: TaskInterface[] = [];
  for (const task of base) {
    const override = overrides.get(task.id);
    if (override === "removed") continue;
    // Completed from here with "hide done" on: it stays in `base`, so turning the switch off shows it.
    if (!override && hideDone && task.completed && saved.has(task.id)) continue;
    tasks.push(override ?? task);
  }
  // A task being saved stays even when a newer answer does not hold it.
  for (const [id, override] of overrides) if (override !== "removed" && !ids.has(id)) tasks.push(override);
  return tasks;
}

function fetchTasks(request: TimelineRequest, { scope, user }: TimelineSource): Promise<TaskInterface[]> {
  const params: TaskListParams = {
    fetchAll: true,
    windowFrom: request.window.start,
    windowTo: windowLastDay(request.window),
    ...(request.hideDone ? {} : { completedFilter: "all" }),
    ...(request.search ? { search: request.search } : {}),
    ...(request.filterPriority ? { filterPriority: request.filterPriority } : {}),
  };
  if (scope) return TaskService.findManyByRelated({ ...params, key: scope.key, id: scope.id });
  if (user) return TaskService.findManyByUser({ ...params, userId: user.id, creator: undefined });
  return TaskService.findMany(params);
}

/** The timeline's tasks for the dates on screen. It keeps the last answer through every load, and lets no
 *  older answer overwrite a newer save. */
export function useTimelineTasks({ scope, user, now }: TimelineSource & { now: Date }): TimelineTasks {
  const t = useTranslations();

  const [request, setRequest] = useState<TimelineRequest>(() => ({
    window: todayWindow("week", now),
    zoom: "week",
    hideDone: true,
    search: "",
    filterPriority: undefined,
    now,
  }));
  const [data, setData] = useState<TimelineData>(EMPTY_DATA);
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useState(false);

  /** The request asked last: every change starts from it. */
  const requestRef = useRef(request);
  /** The request the tasks on screen answer: a failed load returns to it. */
  const appliedRef = useRef(request);
  const loadIdRef = useRef(0);
  /** Orders load starts and save ends, so "after" never depends on the clock. */
  const sequenceRef = useRef(0);
  const pressedRef = useRef(false);
  const progressRef = useRef({ running: false, answered: false });
  /** The outcome of a load that ended while a bar was pressed. */
  const heldRef = useRef<(() => void) | undefined>(undefined);

  const latestRef = useRef({ scope, user, t });
  latestRef.current = { scope, user, t };

  const load = useCallback(async (asked: TimelineRequest): Promise<void> => {
    const next = { ...asked, now: new Date() };
    const loadId = ++loadIdRef.current;
    const startedAt = ++sequenceRef.current;
    requestRef.current = next;
    heldRef.current = undefined;
    progressRef.current.running = true;
    setRequest(next);
    setLoading(true);

    let outcome: () => void;
    try {
      const answer = await fetchTasks(next, latestRef.current);
      outcome = () => {
        appliedRef.current = next;
        progressRef.current.answered = true;
        setData((current) => applyAnswer(current, answer, startedAt, filterOf(next)));
        setLoaded(true);
      };
    } catch (error) {
      outcome = () => {
        requestRef.current = appliedRef.current;
        setRequest(appliedRef.current);
        errorToast({ title: latestRef.current.t("task.timeline.load_error"), error });
      };
    }
    if (loadId !== loadIdRef.current) return;

    const settle = () => {
      outcome();
      progressRef.current.running = false;
      setLoading(false);
    };
    if (pressedRef.current) heldRef.current = settle;
    else settle();
  }, []);

  const change = useCallback((values: Partial<TimelineRequest>) => load({ ...requestRef.current, ...values }), [load]);

  const reload = useCallback(() => change({}), [change]);

  const setZoom = useCallback(
    (zoom: TimelineZoom) => void change({ zoom, window: zoomWindow(requestRef.current.window, zoom) }),
    [change],
  );
  const move = useCallback(
    (direction: -1 | 1) =>
      void change({ window: moveWindow(requestRef.current.window, requestRef.current.zoom, direction) }),
    [change],
  );
  const goToday = useCallback(
    // The day of the last load, like today's line: after midnight it is that load's day until the next one.
    () => void change({ window: todayWindow(requestRef.current.zoom, requestRef.current.now) }),
    [change],
  );
  const setHideDone = useCallback((hideDone: boolean) => void change({ hideDone }), [change]);

  const setPressed = useCallback((active: boolean) => {
    pressedRef.current = active;
    if (active) return;
    const settle = heldRef.current;
    heldRef.current = undefined;
    settle?.();
  }, []);

  const save = useCallback<TimelineTasks["save"]>(
    async ({ task, optimistic, run }) => {
      const override = optimistic ? (optimistic(task) ?? "removed") : undefined;
      const filter = filterOf(appliedRef.current);
      setData((current) => startSave(current, task.id, override));

      let saved: TaskInterface | undefined;
      try {
        saved = await run();
      } catch (error) {
        setData((current) => endSave(current, task.id));
        errorToast({ title: latestRef.current.t("task.errors.save"), error });
        if (isTaskGoneError(error)) await reload();
        return;
      }

      if (saved) {
        const result = { at: ++sequenceRef.current, task: saved, filter };
        const shown = filterOf(appliedRef.current);
        setData((current) => endSave(current, task.id, result, shown));
        return;
      }
      // Saved, and the user can no longer see the task.
      setData((current) => endSave(current, task.id));
      const { t: translate } = latestRef.current;
      errorToast({ title: translate("task.errors.save"), error: translate("task.messages.not_found") });
      await reload();
    },
    [reload],
  );

  const isSaving = useCallback((taskId: string) => data.saving.has(taskId), [data.saving]);

  // Cache Components keeps a visited page alive with its effects off: when they come back the tasks are
  // read again. An effect that merely runs twice before the first answer (StrictMode) asks once.
  useEffect(() => {
    const { running, answered } = progressRef.current;
    if (answered || !running) void reload();
  }, [reload]);

  const { hideDone, search, filterPriority } = request;
  const tasks = useMemo(() => visibleTasks(data, hideDone), [data, hideDone]);

  const retriever = useMemo<DataListRetriever<TaskInterface>>(
    () => ({
      data: tasks,
      isLoaded: loaded,
      isSearch: !!search,
      setReady: () => {},
      search: (text) => change({ search: text }),
      refresh: reload,
      addAdditionalParameter: (key, value) => {
        if (key === "filterPriority") void change({ filterPriority: value ?? undefined });
      },
      removeAdditionalParameter: (key) => {
        if (key === "filterPriority") void change({ filterPriority: undefined });
      },
      setRefreshedElement: (element) =>
        setData((current) => ({
          ...current,
          base: current.base.map((task) => (task.id === element.id ? element : task)),
        })),
      removeElement: (element) =>
        setData((current) => ({ ...current, base: current.base.filter((task) => task.id !== element.id) })),
    }),
    [tasks, loaded, search, change, reload],
  );

  return {
    tasks,
    window: request.window,
    zoom: request.zoom,
    loaded,
    loading,
    now: request.now,
    hideDone,
    search,
    filterPriority,
    setZoom,
    move,
    goToday,
    setHideDone,
    reload,
    setPressed,
    isSaving,
    save,
    retriever,
  };
}
