"use client";

import { DataListRetriever, useDataListRetriever } from "@carlonicora/nextjs-jsonapi/client";
import { ContentTableSearch, SectionHeader } from "@carlonicora/nextjs-jsonapi/components";
import { cn, UserInterface } from "@carlonicora/nextjs-jsonapi/core";
import { useTranslations } from "next-intl";
import { ReactNode, useMemo } from "react";
import { TaskScope } from "../../config/todos.config";
import { TodosModules } from "../../todos.modules";
import { useRefreshOnTaskEditorClose } from "../contexts/TaskContext";
import { TaskInterface } from "../data/TaskInterface";
import { TaskService } from "../data/TaskService";
import { getEisenhowerQuadrant, type EisenhowerQuadrant } from "../utils/getEisenhowerQuadrant";
import { EisenhowerIcon } from "./EisenhowerIcon";
import { TaskCreateButton } from "./forms/TaskCreateButton";
import { TaskMatrixCard } from "./TaskMatrixCard";

const QUADRANTS: {
  key: EisenhowerQuadrant;
  textClass: string;
}[] = [
  { key: "do", textClass: "text-destructive" },
  { key: "defer", textClass: "text-warning" },
  { key: "delegate", textClass: "text-primary" },
  { key: "delete", textClass: "text-muted-foreground" },
];

type EisenhowerMatrixBoardProps = {
  tasks: TaskInterface[];
  dataRetriever?: DataListRetriever<TaskInterface>;
  headerControl?: ReactNode;
  scope?: TaskScope;
};

export function EisenhowerMatrixBoard({ tasks, dataRetriever, headerControl, scope }: EisenhowerMatrixBoardProps) {
  const t = useTranslations();

  const grouped = useMemo(() => {
    const groups: Record<EisenhowerQuadrant, TaskInterface[]> = {
      do: [],
      defer: [],
      delegate: [],
      delete: [],
    };

    // "Today" is read once per grouping pass; the helper itself stays pure.
    const now = new Date();
    for (const task of tasks) {
      if (task.completed) continue;
      const quadrant = getEisenhowerQuadrant(task.priority, task.dueDate, now);
      groups[quadrant].push(task);
    }

    return groups;
  }, [tasks]);

  const Icon = TodosModules.Task.icon;

  return (
    <div className={cn("flex flex-col", headerControl ? "" : "gap-4")}>
      {headerControl ? (
        <div className="bg-card text-primary flex w-full items-center justify-between gap-x-2 rounded-t-lg border-b p-4 font-bold max-md:flex-wrap max-md:gap-y-2">
          <h2 className="text-muted-foreground flex items-center gap-x-2 text-xl font-light whitespace-nowrap">
            {Icon && <Icon className="text-primary h-6 w-6" />}
            {t(`task.eisenhower_matrix`)}
          </h2>
          <div className="flex items-center gap-x-2 max-md:flex-wrap max-md:gap-y-2">
            {headerControl}
            <TaskCreateButton />
            {dataRetriever && <ContentTableSearch data={dataRetriever} />}
          </div>
        </div>
      ) : (
        <div className="flex justify-end">
          <TaskCreateButton />
        </div>
      )}
      <div className={cn("grid grid-cols-2 items-start gap-4 max-md:grid-cols-1", headerControl && "p-4")}>
        {QUADRANTS.map((q) => (
          <div
            key={q.key}
            data-testid={`task-matrix-quadrant-${q.key}`}
            className="flex max-h-96 min-h-48 flex-col rounded-lg border p-4"
          >
            <div className="mb-3 flex items-center gap-2">
              <EisenhowerIcon quadrant={q.key} className="h-5 w-5" />
              <SectionHeader level={3} className={q.textClass}>
                {t(`task.eisenhower.${q.key}`)}
              </SectionHeader>
            </div>
            <div className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto">
              {grouped[q.key].length === 0 ? (
                <p className="text-muted-foreground py-4 text-center text-xs italic">—</p>
              ) : (
                grouped[q.key].map((task) => (
                  <TaskMatrixCard key={task.id} task={task} dataRetriever={dataRetriever} scope={scope} />
                ))
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

type EisenhowerMatrixBoardTabProps = {
  scope?: TaskScope;
  user?: UserInterface;
  headerControl?: ReactNode;
};

/** The board loads every task of the list and shows the open ones; the list filters do not apply. */
export function EisenhowerMatrixBoardTab({ scope, user, headerControl }: EisenhowerMatrixBoardTabProps) {
  const data: DataListRetriever<TaskInterface> = useDataListRetriever({
    module: TodosModules.Task,
    retriever: (params) =>
      scope
        ? TaskService.findManyByRelated({ ...params, key: scope.key, id: scope.id })
        : user
          ? TaskService.findManyByUser({ ...params, userId: user.id, creator: undefined })
          : TaskService.findMany(params),
    retrieverParams: scope
      ? { key: scope.key, id: scope.id, fetchAll: true }
      : user
        ? { userId: user.id, fetchAll: true }
        : { fetchAll: true },
  });

  useRefreshOnTaskEditorClose(data.refresh);

  if (!data.data) return null;

  return <EisenhowerMatrixBoard tasks={data.data} dataRetriever={data} headerControl={headerControl} scope={scope} />;
}
