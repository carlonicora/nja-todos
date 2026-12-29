"use client";

import { useCurrentUserContext } from "@carlonicora/nextjs-jsonapi/contexts";
import { Action } from "@carlonicora/nextjs-jsonapi/core";
import type { TaskScope } from "../../../config/todos.config";
import { TodosModules } from "../../../todos.modules";
import { TaskProvider } from "../../contexts/TaskContext";
import { useTaskDeepLink } from "../../hooks/useTaskDeepLink";
import type { TaskNameBadges } from "../../hooks/useTaskTableStructure";
import { TaskListContainer } from "../containers/TaskListContainer";
import { TaskEditor } from "../editors/TaskEditor";

type RecordTasksProps = {
  /** The record whose page shows the tasks. */
  scope: TaskScope;
  /** Extra badges for a task, rendered after its name in the list's name column. */
  nameBadges?: TaskNameBadges;
};

function RecordTaskDeepLink({ scope }: { scope: TaskScope }): null {
  useTaskDeepLink({ scope });
  return null;
}

/** The tasks linked to one record, for use inside that record's page (a tab): the embedded list, matrix and
 *  timeline, the editor and `?task=<id>`. A new task is linked to the record. Renders nothing without Read on Tasks. */
export function RecordTasks({ scope, nameBadges }: RecordTasksProps) {
  const { hasPermissionToModule } = useCurrentUserContext();
  if (!hasPermissionToModule({ module: TodosModules.Task, action: Action.Read })) return null;

  return (
    <TaskProvider scope={scope}>
      <RecordTaskDeepLink scope={scope} />
      <TaskListContainer scope={scope} nameBadges={nameBadges} embedded />
      <TaskEditor />
    </TaskProvider>
  );
}
