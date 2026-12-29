"use client";

import { usePageUrlGenerator } from "@carlonicora/nextjs-jsonapi/client";
import { SharedProvider } from "@carlonicora/nextjs-jsonapi/contexts";
import { errorToast } from "@carlonicora/nextjs-jsonapi/components";
import { BreadcrumbItemData, showError } from "@carlonicora/nextjs-jsonapi/core";
import { useTranslations } from "next-intl";
import { createContext, ReactNode, useContext, useEffect, useRef, useState } from "react";
import { getTodosConfig, TaskScope } from "../../config/todos.config";
import { isNotFoundError } from "../../utils/isNotFoundError";
import { TaskInterface } from "../data/TaskInterface";
import { TaskService } from "../data/TaskService";

/** Values a new task starts with, given by the page that opens it. */
export type NewTaskDefaults = { dueDate?: Date };

export type TaskContextType = {
  task: TaskInterface | undefined;
  scope: TaskScope | undefined;
  /** Opens the editor on a fresh read of the task (`GET tasks/:id`): rows, cards and app code use this. */
  setTaskId: (taskId: string) => Promise<void>;
  /** Opens the editor on a new task, seeded with `defaults` when given. */
  setNewTask: (defaults?: NewTaskDefaults) => void;
  newTaskDefaults: NewTaskDefaults | undefined;
  /** Opens the editor on a task the caller has just read (the deep link). */
  showTask: (task: TaskInterface) => void;
  taskEditorShown: boolean;
  setTaskEditorShown: (value: boolean) => void;
  hideTaskEditor: () => void;
  /** Replaces the current task with a saved copy. Never opens the editor, and ignores a task that is no
   *  longer the current one (a save that resolves after the editor moved on). */
  setCurrentTask: (task: TaskInterface) => void;
  version: number;
};

const TaskContext = createContext<TaskContextType | undefined>(undefined);

type TaskProviderProps = {
  children: ReactNode;
  /** The linked record of this page: a new task's link is prefilled from it. */
  scope?: TaskScope;
};

export function TaskProvider({ children, scope }: TaskProviderProps) {
  const generateUrl = usePageUrlGenerator();
  const t = useTranslations();
  const pageUrl = getTodosConfig().pageUrl;

  const [task, setTask] = useState<TaskInterface | undefined>(undefined);
  const [newTaskDefaults, setNewTaskDefaults] = useState<NewTaskDefaults | undefined>(undefined);
  const [taskEditorShown, setTaskEditorShown] = useState<boolean>(false);
  const [version, setVersion] = useState<number>(0);

  const setTaskId = async (taskId: string) => {
    try {
      setTask(await TaskService.findOne({ id: taskId }));
      setNewTaskDefaults(undefined);
      setTaskEditorShown(true);
    } catch (error) {
      // Same answers as the deep link: a deleted task, one of another company and one the user may not
      // see are "not found"; anything else is a load error. The editor stays closed either way.
      if (isNotFoundError(error))
        showError(t("task.messages.not_found"), { description: t("task.messages.not_found_description") });
      else errorToast({ title: t("task.errors.load"), error });
    }
  };

  const showTask = (currentTask: TaskInterface) => {
    setTask(currentTask);
    setNewTaskDefaults(undefined);
    setTaskEditorShown(true);
  };

  const setCurrentTask = (currentTask: TaskInterface) => {
    setVersion((prev) => prev + 1);
    setTask((prev) => (prev?.id === currentTask.id ? currentTask : prev));
  };

  const setNewTask = (defaults?: NewTaskDefaults) => {
    setTask(undefined);
    setNewTaskDefaults(defaults);
    setTaskEditorShown(true);
  };

  const hideTaskEditor = () => {
    setTask(undefined);
    setNewTaskDefaults(undefined);
    setTaskEditorShown(false);
  };

  const content = (
    <TaskContext.Provider
      value={{
        task: task,
        scope: scope,
        setTaskId: setTaskId,
        setNewTask: setNewTask,
        newTaskDefaults: newTaskDefaults,
        showTask: showTask,
        taskEditorShown: taskEditorShown,
        setTaskEditorShown: setTaskEditorShown,
        hideTaskEditor: hideTaskEditor,
        setCurrentTask: setCurrentTask,
        version: version,
      }}
    >
      {children}
    </TaskContext.Provider>
  );

  // Without a module page, or on a page scoped to one record (that record's page owns the
  // breadcrumb and title), the app's own page keeps its breadcrumb and title.
  if (!pageUrl || scope) return content;

  const breadcrumb = (): BreadcrumbItemData[] => [
    {
      name: t(`entities.tasks`, { count: 2 }),
      href: generateUrl({ page: pageUrl }),
    },
  ];

  const title = () => ({
    type: t(`entities.tasks`, { count: task ? 1 : 2 }),
  });

  return <SharedProvider value={{ breadcrumbs: breadcrumb(), title: title() }}>{content}</SharedProvider>;
}

const defaultTaskContext: TaskContextType = {
  task: undefined,
  scope: undefined,
  setTaskId: async () => {},
  setNewTask: () => {},
  newTaskDefaults: undefined,
  showTask: () => {},
  taskEditorShown: false,
  setTaskEditorShown: () => {},
  hideTaskEditor: () => {},
  setCurrentTask: () => {},
  version: 0,
};

export function useTaskContext(): TaskContextType {
  return useContext(TaskContext) ?? defaultTaskContext;
}

export const useRefreshOnTaskEditorClose = (refresh: () => void) => {
  const { taskEditorShown } = useTaskContext();
  const prevEditorShown = useRef(taskEditorShown);

  useEffect(() => {
    if (prevEditorShown.current && !taskEditorShown) refresh();
    prevEditorShown.current = taskEditorShown;
  }, [taskEditorShown]);
};
