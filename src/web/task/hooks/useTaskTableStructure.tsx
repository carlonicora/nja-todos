"use client";

import {
  registerTableGenerator,
  TableContent,
  usePageUrlGenerator,
  UseTableStructureHook,
} from "@carlonicora/nextjs-jsonapi/client";
import {
  Badge,
  cellDate,
  cellId,
  DatePickerPopover,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  errorToast,
  Link,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  UserAvatar,
  UserSearchPopover,
} from "@carlonicora/nextjs-jsonapi/components";
import { useCurrentUserContext, useDateFormatter, useMountedNow } from "@carlonicora/nextjs-jsonapi/contexts";
import { Action, cn } from "@carlonicora/nextjs-jsonapi/core";
import { ColumnDef } from "@tanstack/react-table";
import { ChevronDown, CircleCheckIcon, CircleX } from "lucide-react";
import { useTranslations } from "next-intl";
import { ReactNode, useMemo, useState } from "react";
import { TASK_ENDPOINT } from "../../../shared/todos.endpoints";
import { TaskPriority } from "../../../shared/task.priority";
import { getLinkedLabel, getTodosConfig, TaskScope } from "../../config/todos.config";
import { TodosModules } from "../../todos.modules";
import { isNotFoundError, isTaskGoneError } from "../../utils/isNotFoundError";
import { EisenhowerIcon } from "../components/EisenhowerIcon";
import { useTaskContext } from "../contexts/TaskContext";
import { TaskFields } from "../data/TaskFields";
import { TaskInterface } from "../data/TaskInterface";
import { TaskService } from "../data/TaskService";
import { getTaskPrioritiesSelectOptions } from "../lib/task.priority.options";
import { dueDateAsLocal } from "../utils/dueDate";
import { getEisenhowerQuadrant } from "../utils/getEisenhowerQuadrant";
import { isTaskOverdue } from "../utils/isTaskOverdue";

/** Extra badges an app shows on a task's row, after its name (e.g. an activity count). Return null for none. */
export type TaskNameBadges = (task: TaskInterface) => ReactNode;

/** The due date text of a row: a leaf, because the date formatter may suspend. */
function DueDateText({ date, overdue }: { date: Date; overdue: boolean }) {
  const { format } = useDateFormatter();
  return (
    <span className={cn("text-xs", overdue ? "text-destructive" : "text-muted-foreground")}>
      {format(dueDateAsLocal(date), "dateMedium")}
    </span>
  );
}

const getBadgeVariant = (priority: string) =>
  priority === "high" ? "destructive" : priority === "medium" ? "default" : "secondary";

// The editable cells are module-level components: a component defined inside a cell renderer is a new
// type on every render, so React would remount it (and drop its hover state) each time the table renders.

function AssigneeCell({
  task,
  onChange,
  onClear,
}: {
  task: TaskInterface;
  onChange: (userId: string) => void;
  onClear: () => void;
}) {
  const t = useTranslations();
  const [isHovered, setIsHovered] = useState(false);

  return (
    <div className="group inline-flex items-center gap-1">
      <UserSearchPopover onSelect={onChange} align="start">
        <div
          data-testid={`task-row-assignee-${task.id}`}
          className="inline-flex cursor-pointer items-center gap-1 max-md:min-h-[44px] max-md:min-w-[44px]"
          onMouseEnter={() => setIsHovered(true)}
          onMouseLeave={() => setIsHovered(false)}
          onClick={(e: { stopPropagation: () => void }) => e.stopPropagation()}
        >
          {task.assignee ? (
            <div className="flex items-center gap-2">
              <UserAvatar user={task.assignee} showTooltip={false} showLink={false} />
            </div>
          ) : (
            <span className="text-muted-foreground text-xs">{t(`task.fields.assignee.placeholder`)}</span>
          )}
          <ChevronDown
            data-testid={`task-row-assignee-chevron-${task.id}`}
            className={cn("h-3 w-3 transition-opacity", isHovered ? "opacity-100" : "opacity-0", "max-md:opacity-100")}
          />
        </div>
      </UserSearchPopover>
      {task.assignee && (
        <button
          type="button"
          data-testid="task-row-assignee-clear"
          aria-label={t("task.fields.assignee.clear")}
          className="text-muted-foreground hover:text-destructive opacity-0 group-hover:opacity-100 max-md:flex max-md:size-[44px] max-md:items-center max-md:justify-center max-md:opacity-100"
          onClick={(e) => {
            e.stopPropagation();
            onClear();
          }}
        >
          <CircleX className="h-3 w-3" />
        </button>
      )}
    </div>
  );
}

function PriorityCell({ task, onChange }: { task: TaskInterface; onChange: (priority: string) => void }) {
  const t = useTranslations();
  const [isHovered, setIsHovered] = useState(false);
  const priorityOptions = getTaskPrioritiesSelectOptions((key, values) => t(key, values as any));

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        data-testid={`task-row-priority-${task.id}`}
        className="inline-flex cursor-pointer items-center gap-1 px-1 max-md:min-h-[44px] max-md:min-w-[44px]"
        onMouseEnter={() => setIsHovered(true)}
        onMouseLeave={() => setIsHovered(false)}
        onClick={(e: { stopPropagation: () => void }) => e.stopPropagation()}
      >
        {task.priority ? (
          <Badge variant={getBadgeVariant(task.priority)}>{t(`task.priorities`, { priority: task.priority })}</Badge>
        ) : (
          <></>
        )}
        <ChevronDown
          className={cn("h-3 w-3 transition-opacity", isHovered ? "opacity-100" : "opacity-0", "max-md:opacity-100")}
        />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" onClick={(e: { stopPropagation: () => void }) => e.stopPropagation()}>
        {task.priority && (
          <DropdownMenuItem
            onClick={(e) => {
              e.stopPropagation();
              onChange("");
            }}
          >
            <span className="text-muted-foreground text-xs">{t(`task.fields.priority.none`)}</span>
          </DropdownMenuItem>
        )}
        {priorityOptions.map((option) => (
          <DropdownMenuItem
            key={option.id}
            onClick={(e) => {
              e.stopPropagation();
              onChange(option.id);
            }}
          >
            <Badge variant={getBadgeVariant(option.id)} className="cursor-pointer">
              {option.text}
            </Badge>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function DueDateCell({
  task,
  canEdit,
  onSelect,
}: {
  task: TaskInterface;
  canEdit: boolean;
  onSelect: (date?: Date) => void;
}) {
  const t = useTranslations();
  const [isHovered, setIsHovered] = useState(false);
  const now = useMountedNow();
  const isOverdue = isTaskOverdue(task, now);

  const text = task.dueDate ? (
    <DueDateText date={task.dueDate} overdue={isOverdue} />
  ) : (
    <span className="text-muted-foreground text-xs">{t(`task.fields.due_date.placeholder`)}</span>
  );

  if (!canEdit) return text;

  return (
    <DatePickerPopover
      value={task.dueDate ? dueDateAsLocal(task.dueDate) : undefined}
      onSelect={onSelect}
      align="start"
      nativeButton={false}
    >
      <div
        data-testid={`task-row-due-date-${task.id}`}
        className="inline-flex cursor-pointer items-center gap-1 max-md:min-h-[44px] max-md:min-w-[44px]"
        onMouseEnter={() => setIsHovered(true)}
        onMouseLeave={() => setIsHovered(false)}
        onClick={(e: { stopPropagation: () => void }) => e.stopPropagation()}
      >
        {text}
        <ChevronDown
          className={cn("h-3 w-3 transition-opacity", isHovered ? "opacity-100" : "opacity-0", "max-md:opacity-100")}
        />
      </div>
    </DatePickerPopover>
  );
}

export const useTaskTableStructure: UseTableStructureHook<TaskInterface, TaskFields> = (params) => {
  const t = useTranslations();
  const generateUrl = usePageUrlGenerator();
  const { setTaskId } = useTaskContext();
  const { hasPermissionToModule } = useCurrentUserContext();
  // Update is checked on the task itself, the same way the editor checks it.
  const canEdit = (task: TaskInterface) =>
    hasPermissionToModule({ module: TodosModules.Task, action: Action.Update, data: task });
  // "Today" for the quadrant icons, read once per render pass.
  const now = new Date();
  const scope = params.context?.scope as TaskScope | undefined;
  // The app's extra badges for a task, rendered after the name (TasksList / TaskListContainer `nameBadges`).
  const nameBadges = params.context?.nameBadges as TaskNameBadges | undefined;

  // No optimistic update: on failure the row keeps its saved value. A task that is gone
  // (404) refreshes the list, so the row disappears. So does a save that returns nothing: it succeeded,
  // and the user can no longer see the task.
  const saveRow = async (call: () => Promise<TaskInterface | undefined>) => {
    try {
      const updated = await call();
      if (updated) params.dataRetriever?.setRefreshedElement(updated);
      else await params.dataRetriever?.refresh();
    } catch (error) {
      errorToast({ title: t("task.errors.save"), error });
      if (isTaskGoneError(error)) await params.dataRetriever?.refresh();
    }
  };

  // Completing or reopening moves the task out of the current list (open tasks by default,
  // completed ones under the Completed filter), so the list reloads instead of patching the row.
  const toggleCompleted = async (task: TaskInterface) => {
    try {
      await TaskService.toggleComplete({ taskId: task.id, completed: !task.completed });
    } catch (error) {
      errorToast({ title: t("task.errors.save"), error });
      if (!isTaskGoneError(error)) return;
    }
    await params.dataRetriever?.refresh();
  };

  const updatePriority = (task: TaskInterface, newPriority: string) =>
    saveRow(() =>
      TaskService.patch({ id: task.id, priority: newPriority === "" ? null : (newPriority as TaskPriority) }),
    );

  const changeAssignee = (task: TaskInterface, newAssigneeId: string) =>
    saveRow(() => TaskService.changeAssignee({ taskId: task.id, assigneeId: newAssigneeId }));

  const clearAssignee = (task: TaskInterface) =>
    saveRow(async () => {
      await TaskService.clearAssignee({ taskId: task.id });
      try {
        return await TaskService.findOne({ id: task.id });
      } catch (error) {
        // The save succeeded and ended the user's own access to the task.
        if (isNotFoundError(error)) return undefined;
        throw error;
      }
    });

  const updateDueDate = (task: TaskInterface, newDueDate?: Date) =>
    saveRow(() => TaskService.patch({ id: task.id, dueDate: newDueDate ?? null }));

  const linkRelationships = getTodosConfig().relationships.filter((r) => r.key !== scope?.key);

  const tableData = useMemo(() => {
    return params.data.map((task: TaskInterface) => {
      const entry: TableContent<TaskInterface> = {
        jsonApiData: task,
      };
      entry[TaskFields.taskId] = task.id;
      params.fields.forEach((field) => {
        entry[field] = task[field as keyof TaskInterface];
      });
      return entry;
    });
  }, [params.data, params.fields]);

  const fieldColumnMap: Partial<Record<TaskFields, () => any>> = {
    [TaskFields.taskId]: () =>
      cellId({
        name: "taskId",
        checkedIds: params.checkedIds,
        toggleId: params.toggleId,
      }),
    [TaskFields.name]: () => ({
      id: "name",
      accessorKey: "name",
      header: t(`task.fields.name.label`),
      meta: { className: "w-96 list-cell-wrap" },
      cell: ({ row }: { row: TableContent<TaskInterface> }) => {
        const task: TaskInterface = row.original.jsonApiData;
        return (
          <div
            data-testid={`task-row-${task.id}`}
            data-phone-tap=""
            className={`flex cursor-pointer items-center gap-x-2 ${task.completed ? `text-muted-foreground` : `text-primary`}`}
            onClick={() => setTaskId(task.id)}
          >
            {canEdit(task) && (
              <span
                className="flex max-md:size-[44px] max-md:shrink-0 max-md:items-center max-md:justify-center"
                onClick={(e) => {
                  e.stopPropagation();
                  toggleCompleted(task);
                }}
              >
                <CircleCheckIcon
                  data-testid="task-toggle-complete"
                  className={`h-5 w-5 min-w-5 ${task.completed ? `text-muted fill-success` : `text-muted-foreground hover:text-success`}`}
                />
              </span>
            )}
            {!task.completed && (
              <EisenhowerIcon
                quadrant={getEisenhowerQuadrant(task.priority || undefined, task.dueDate, now)}
                className="h-4 w-4 min-w-4"
              />
            )}
            <span className="w-0 flex-1 truncate">{task.name}</span>
            {nameBadges?.(task)}
          </div>
        );
      },
      enableSorting: true,
      enableHiding: false,
    }),
    [TaskFields.assignee]: () => ({
      id: "assignee",
      accessorKey: "assignee",
      header: t(`task.fields.assignee.label`),
      cell: ({ row }: { row: TableContent<TaskInterface> }) => {
        const task: TaskInterface = row.original.jsonApiData;

        if (!canEdit(task)) return task.assignee ? <UserAvatar user={task.assignee} showLink={false} /> : null;

        return (
          <AssigneeCell
            task={task}
            onChange={(userId) => changeAssignee(task, userId)}
            onClear={() => clearAssignee(task)}
          />
        );
      },
      enableSorting: false,
      enableHiding: false,
    }),
    [TaskFields.owner]: () => ({
      id: "owner",
      accessorKey: "owner",
      header: () => <span className="sr-only">{t("task.fields.owner.label")}</span>,
      cell: ({ row }: { row: TableContent<TaskInterface> }) => {
        const task: TaskInterface = row.original.jsonApiData;
        return task.creator ? <UserAvatar user={task.creator} showLink={false} /> : null;
      },
      enableSorting: false,
      enableHiding: false,
    }),
    [TaskFields.priority]: () => ({
      id: "priority",
      accessorKey: "priority",
      header: t(`task.fields.priority.label`),
      cell: ({ row }: { row: TableContent<TaskInterface> }) => {
        const task: TaskInterface = row.original.jsonApiData;

        if (!canEdit(task))
          return task.priority ? (
            <Badge variant={getBadgeVariant(task.priority)}>{t(`task.priorities`, { priority: task.priority })}</Badge>
          ) : null;

        return <PriorityCell task={task} onChange={(priority) => updatePriority(task, priority)} />;
      },
      enableSorting: true,
      enableHiding: false,
    }),
    [TaskFields.relationships]: () =>
      linkRelationships.length === 0
        ? undefined
        : {
            id: "relationships",
            accessorKey: "relationships",
            header: t(`task.fields.relationships.label`),
            cell: ({ row }: { row: TableContent<TaskInterface> }) => {
              const task: TaskInterface = row.original.jsonApiData;

              const items = linkRelationships.flatMap((r) =>
                task
                  .relatedMany(r.key)
                  .map((entity) => ({ id: entity.id, label: getLinkedLabel(r, entity), module: r.module() })),
              );

              if (items.length === 0) return <></>;

              return (
                <div className="flex flex-wrap items-center gap-1">
                  {items.map(({ id, label, module }) => {
                    const Icon = module.icon;
                    return (
                      <Tooltip key={`${module.name}-${id}`}>
                        <TooltipTrigger
                          render={
                            module.pageUrl ? (
                              <Link
                                href={generateUrl({ page: module, id })}
                                onClick={(e: { stopPropagation: () => void }) => e.stopPropagation()}
                              />
                            ) : (
                              <span />
                            )
                          }
                        >
                          <Badge variant="secondary" className="inline-flex items-center gap-1 font-normal">
                            {Icon && <Icon className="h-4 w-4" />}
                            <span className="max-w-[140px] truncate">{label}</span>
                          </Badge>
                        </TooltipTrigger>
                        <TooltipContent>{t(`entities.${module.name}`, { count: 1 })}</TooltipContent>
                      </Tooltip>
                    );
                  })}
                </div>
              );
            },
            enableSorting: false,
            enableHiding: false,
          },
    [TaskFields.createdAt]: () =>
      cellDate({
        name: "createdAt",
        title: t(`task.fields.created_at.label`),
      }),
    [TaskFields.dueDate]: () => ({
      id: "dueDate",
      accessorKey: "dueDate",
      header: t(`task.fields.due_date.label`),
      cell: ({ row }: { row: TableContent<TaskInterface> }) => {
        const task: TaskInterface = row.original.jsonApiData;

        return <DueDateCell task={task} canEdit={canEdit(task)} onSelect={(date) => updateDueDate(task, date)} />;
      },
      enableSorting: true,
      enableHiding: false,
    }),
    [TaskFields.updatedAt]: () =>
      cellDate({
        name: "updatedAt",
        title: t(`task.fields.updated_at.label`),
      }),
  };

  const columns = useMemo(() => {
    return params.fields.map((field) => fieldColumnMap[field]?.()).filter((col) => col !== undefined) as ColumnDef<
      TableContent<TaskInterface>
    >[];
  }, [params.fields, fieldColumnMap, t, generateUrl]);

  return useMemo(() => ({ data: tableData, columns: columns }), [tableData, columns]);
};

// Registered by the endpoint name (= the module name): the modules are not in the registry at import time.
registerTableGenerator(TASK_ENDPOINT, useTaskTableStructure);
