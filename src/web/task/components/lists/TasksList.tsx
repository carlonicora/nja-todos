"use client";

import { DataListRetriever, useDataListRetriever } from "@carlonicora/nextjs-jsonapi/client";
import { ContentListTable } from "@carlonicora/nextjs-jsonapi/components";
import { UserInterface } from "@carlonicora/nextjs-jsonapi/core";
import { useTranslations } from "next-intl";
import { ReactNode, useEffect, useRef } from "react";
import { getTodosConfig, TaskScope } from "../../../config/todos.config";
import { TodosModules } from "../../../todos.modules";
import { useRefreshOnTaskEditorClose } from "../../contexts/TaskContext";
import { TaskFields } from "../../data/TaskFields";
import { TaskInterface } from "../../data/TaskInterface";
import { TaskService } from "../../data/TaskService";
import { useTaskOverdueParam } from "../../hooks/useTaskOverdueParam";
import type { TaskNameBadges } from "../../hooks/useTaskTableStructure";
import "../../hooks/useTaskTableStructure";
import { TaskListFilters } from "../filters/TaskListFilters";
import { TaskCreateButton } from "../forms/TaskCreateButton";

type TasksListProps = {
  /** Scopes the list to the tasks linked to one record. */
  scope?: TaskScope;
  user?: UserInterface;
  type?: "assigned" | "created";
  headerControl?: ReactNode;
  fullWidth?: boolean;
  /** Show at most this many rows and no pagination footer. */
  limit?: number;
  /** Extra badges for a task, rendered after its name in the name column. */
  nameBadges?: TaskNameBadges;
};

export function TasksList({ scope, user, type, headerControl, fullWidth, limit, nameBadges }: TasksListProps = {}) {
  const t = useTranslations();

  const creatorFlag = type === "created" ? true : undefined;

  const overdueParam = useTaskOverdueParam();

  const data: DataListRetriever<TaskInterface> = useDataListRetriever({
    // Held until the address has been read, so `overdue=true` costs one filtered request.
    ready: false,
    module: TodosModules.Task,
    retriever: (params) =>
      scope
        ? TaskService.findManyByRelated({ ...params, key: scope.key, id: scope.id })
        : user
          ? TaskService.findManyByUser({ ...params, userId: user.id, creator: creatorFlag })
          : TaskService.findMany(params),
    retrieverParams: scope
      ? { key: scope.key, id: scope.id, ...(limit ? { pageSize: limit } : {}) }
      : user
        ? { userId: user.id, creator: creatorFlag, ...(limit ? { pageSize: limit } : {}) }
        : {},
  });

  useRefreshOnTaskEditorClose(data.refresh);

  // Releases the list exactly once, when the address has been read. `addAdditionalParameter`
  // sets the retriever ready itself, so the first request already carries the filter.
  const releasedRef = useRef(false);
  useEffect(() => {
    if (!overdueParam.ready || releasedRef.current) return;
    releasedRef.current = true;
    if (overdueParam.overdue) data.addAdditionalParameter("completedFilter", "overdue");
    else data.setReady(true);
  }, [overdueParam.ready, overdueParam.overdue, data]);

  const showLinks = getTodosConfig().relationships.filter((r) => r.key !== scope?.key).length > 0;

  const fields = [
    TaskFields.name,
    TaskFields.assignee,
    TaskFields.priority,
    TaskFields.dueDate,
    ...(showLinks ? [TaskFields.relationships] : []),
    TaskFields.owner,
  ];

  const functions: ReactNode[] = user ? [] : [<TaskCreateButton key="new-task" />];

  const title = user
    ? type === "created"
      ? t(`task.my_created_tasks`)
      : t(`task.my_tasks`)
    : t(`entities.tasks`, { count: 2 });

  const filters = user ? (
    <div className="flex items-center gap-x-2 max-md:flex-wrap max-md:gap-y-2">
      <TaskListFilters data={data} overdue={overdueParam.overdue} onOverdueChange={overdueParam.setOverdue} />
      {headerControl}
      <TaskCreateButton />
    </div>
  ) : (
    <div className="flex items-center gap-x-2 max-md:flex-wrap max-md:gap-y-2">
      {headerControl}
      <TaskListFilters data={data} overdue={overdueParam.overdue} onOverdueChange={overdueParam.setOverdue} />
    </div>
  );

  return (
    <ContentListTable
      data={data}
      fields={fields}
      tableGeneratorType={TodosModules.Task}
      context={{ scope, nameBadges }}
      title={title}
      functions={functions}
      filters={filters}
      allowSearch={limit ? false : undefined}
      fullWidth={fullWidth}
      hidePagination={!!limit}
    />
  );
}
