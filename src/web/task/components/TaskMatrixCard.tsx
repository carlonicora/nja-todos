"use client";

import { DataListRetriever, usePageUrlGenerator } from "@carlonicora/nextjs-jsonapi/client";
import { Badge, errorToast, Link } from "@carlonicora/nextjs-jsonapi/components";
import { useCurrentUserContext, useDateFormatter, useMountedNow } from "@carlonicora/nextjs-jsonapi/contexts";
import { Action, cn } from "@carlonicora/nextjs-jsonapi/core";
import { CalendarIcon, CircleCheckIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { getLinkedLabel, getTodosConfig, TaskScope } from "../../config/todos.config";
import { TodosModules } from "../../todos.modules";
import { isTaskGoneError } from "../../utils/isNotFoundError";
import { useTaskContext } from "../contexts/TaskContext";
import { TaskInterface } from "../data/TaskInterface";
import { TaskService } from "../data/TaskService";
import { dueDateAsLocal } from "../utils/dueDate";
import { isTaskOverdue } from "../utils/isTaskOverdue";

type TaskMatrixCardProps = {
  task: TaskInterface;
  dataRetriever?: DataListRetriever<TaskInterface>;
  scope?: TaskScope;
};

/** The card's due date: a leaf, because the date formatter may suspend. */
function DueDate({ date, completed }: { date: Date; completed: boolean }) {
  const { format } = useDateFormatter();
  const now = useMountedNow();
  const isOverdue = isTaskOverdue({ dueDate: date, completed }, now);

  return (
    <div
      className={cn(
        "flex items-center gap-1 whitespace-nowrap text-xs",
        isOverdue ? "text-destructive" : "text-muted-foreground",
      )}
    >
      <CalendarIcon className="h-3 w-3" />
      {format(dueDateAsLocal(date), "dateMedium")}
    </div>
  );
}

export function TaskMatrixCard({ task, dataRetriever, scope }: TaskMatrixCardProps) {
  const t = useTranslations();
  const { setTaskId } = useTaskContext();
  const { hasPermissionToModule } = useCurrentUserContext();
  const generateUrl = usePageUrlGenerator();

  // Update is checked on the task itself, the same way the editor checks it.
  const canEdit = hasPermissionToModule({ module: TodosModules.Task, action: Action.Update, data: task });

  const toggleCompleted = async () => {
    try {
      const updatedTask = await TaskService.toggleComplete({ taskId: task.id, completed: !task.completed });
      if (updatedTask) dataRetriever?.setRefreshedElement(updatedTask);
      // Saved, and the user can no longer see the task.
      else await dataRetriever?.refresh();
    } catch (error) {
      errorToast({ title: t("task.errors.save"), error });
      if (isTaskGoneError(error)) await dataRetriever?.refresh();
    }
  };

  const badgeVariant = task.priority === "high" ? "destructive" : task.priority === "medium" ? "default" : "secondary";

  const links = getTodosConfig()
    .relationships.filter((r) => r.key !== scope?.key)
    .flatMap((r) =>
      task
        .relatedMany(r.key)
        .map((entity) => ({ id: entity.id, label: getLinkedLabel(r, entity), module: r.module() })),
    );

  return (
    <div
      data-testid={`task-matrix-card-${task.id}`}
      className="flex cursor-pointer flex-col gap-1 rounded bg-card px-3 py-2 transition-colors hover:bg-accent"
      onClick={() => setTaskId(task.id)}
    >
      <div className="flex items-center gap-2">
        {canEdit && (
          <CircleCheckIcon
            data-testid="task-matrix-toggle-complete"
            className="h-4 w-4 min-w-4 text-muted-foreground hover:text-success"
            onClick={(e) => {
              e.stopPropagation();
              toggleCompleted();
            }}
          />
        )}
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm">{task.name}</div>
        </div>
        {task.priority && (
          <Badge variant={badgeVariant} className="text-xs">
            {t(`task.priorities`, { priority: task.priority })}
          </Badge>
        )}
        {task.dueDate && <DueDate date={task.dueDate} completed={task.completed} />}
      </div>
      {links.length > 0 && (
        <div className="ms-6 flex flex-wrap items-center gap-1">
          {links.map(({ id, label, module }) => {
            const badge = (
              <Badge variant="secondary" className="max-w-[140px] truncate">
                {label}
              </Badge>
            );
            return module.pageUrl ? (
              <Link
                key={`${module.name}-${id}`}
                href={generateUrl({ page: module, id })}
                onClick={(e: { stopPropagation: () => void }) => e.stopPropagation()}
              >
                {badge}
              </Link>
            ) : (
              <span key={`${module.name}-${id}`}>{badge}</span>
            );
          })}
        </div>
      )}
    </div>
  );
}
