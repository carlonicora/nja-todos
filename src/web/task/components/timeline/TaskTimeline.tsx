"use client";

import { SectionHeader } from "@carlonicora/nextjs-jsonapi/components";
import { useMountedNow } from "@carlonicora/nextjs-jsonapi/contexts";
import { formatLocalDate, UserInterface } from "@carlonicora/nextjs-jsonapi/core";
import { useTranslations } from "next-intl";
import { Fragment, ReactNode, useLayoutEffect, useMemo, useRef, useState } from "react";
import { getProjectRelationships, TaskScope } from "../../../config/todos.config";
import { useRefreshOnTaskEditorClose, useTaskContext } from "../../contexts/TaskContext";
import type { TaskInterface } from "../../data/TaskInterface";
import { TaskService } from "../../data/TaskService";
import { useTimelineDrag } from "../../hooks/useTimelineDrag";
import { useTimelineTasks } from "../../hooks/useTimelineTasks";
import { DragMode, dragResult } from "../../timeline/timelineDrag";
import { groupTasks } from "../../timeline/timelineGroups";
import { type BarLayout, layoutRow } from "../../timeline/timelineLayout";
import { LANES_CELL, LEFT_CELL, TaskTimelineHeader, TimelineBackground } from "./TaskTimelineHeader";
import { TaskTimelineRow } from "./TaskTimelineRow";
import { TaskTimelineToolbar } from "./TaskTimelineToolbar";

type TaskTimelineTabProps = {
  scope?: TaskScope;
  user?: UserInterface;
  headerControl?: ReactNode;
};

/** The same model with some values answered differently: what a bar shows until its save answers. */
function withOverride<T extends object>(target: T, values: Partial<T>): T {
  return new Proxy(target, {
    get: (model, key, receiver) => (key in values ? values[key as keyof T] : Reflect.get(model, key, receiver)),
  });
}

/** The task after a drag of `days`, or undefined when the drag changes nothing or is refused. */
function draggedTask(task: TaskInterface, mode: DragMode, days: number): TaskInterface | undefined {
  const change = dragResult({ task, mode, days });
  if (!change) return undefined;
  // The model's due date is UTC midnight of its day; the drag's is local midnight.
  const values = change.dueDate ? { dueDate: new Date(formatLocalDate(change.dueDate)) } : change;
  return withOverride(task, values);
}

const countOpen = (bars: BarLayout[]) =>
  new Set(bars.filter(({ task }) => !task.completed).map(({ task }) => task.id)).size;

/** The tasks of a user or a record as bars over the days, one row per project. */
export function TaskTimelineTab(props: TaskTimelineTabProps) {
  const mountedNow = useMountedNow();
  if (!mountedNow) return null;
  return <Timeline {...props} mountedNow={mountedNow} />;
}

function Timeline({ scope, user, headerControl, mountedNow }: TaskTimelineTabProps & { mountedNow: Date }) {
  const t = useTranslations();
  const { setTaskId } = useTaskContext();

  const timeline = useTimelineTasks({ scope, user, now: mountedNow });
  const { tasks, window, now, loading } = timeline;
  useRefreshOnTaskEditorClose(timeline.reload);

  const lanesRef = useRef<HTMLDivElement>(null);
  const [lanesWidth, setLanesWidth] = useState(0);
  useLayoutEffect(() => {
    if (!lanesRef.current) return;
    const observer = new ResizeObserver(([entry]) => setLanesWidth(entry.contentRect.width));
    observer.observe(lanesRef.current);
    return () => observer.disconnect();
  }, []);
  // 0 until the first measure: nothing is placed before it.
  const dayWidth = lanesWidth / window.days;

  const { drag, handlers, wasDragged } = useTimelineDrag({
    dayWidth,
    window,
    onPressChange: timeline.setPressed,
    onDrop: (task, mode, days) => {
      const change = dragResult({ task, mode, days });
      if (!change) return;
      void timeline.save({
        task,
        optimistic: (current) => draggedTask(current, mode, days),
        run: () => TaskService.patch({ id: task.id, ...change }),
      });
    },
  });

  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const toggleGroup = (key: string) =>
    setCollapsed((current) => {
      const next = new Set(current);
      if (!next.delete(key)) next.add(key);
      return next;
    });

  const projects = getProjectRelationships();
  const hasLeftColumn = projects.length > 0 && !projects.some(({ key }) => key === scope?.key);

  const scopeKey = scope?.key;
  const scopeId = scope?.id;
  const groups = useMemo(() => {
    if (dayWidth === 0) return [];
    return groupTasks({
      tasks,
      projects: getProjectRelationships(),
      scope: scopeKey && scopeId ? { key: scopeKey, id: scopeId } : undefined,
    })
      .map((group) => ({
        ...group,
        rows: group.rows
          .map((row) => ({ row, ...layoutRow({ tasks: row.tasks, window, dayWidth }) }))
          .filter(({ bars }) => bars.length > 0),
      }))
      .filter(({ rows }) => rows.length > 0);
  }, [tasks, window, dayWidth, scopeKey, scopeId]);

  /** The bar where the running drag puts it, on the lane it had: lanes are packed again from the drop on. */
  const dragged = (bar: BarLayout): BarLayout => {
    const moved = drag && draggedTask(bar.task, drag.mode, drag.days);
    const placed = moved && layoutRow({ tasks: [moved], window, dayWidth }).bars[0];
    if (!placed) return bar;
    const { left, width, spanLeft, spanWidth, span } = placed;
    return { ...bar, left, width, spanLeft, spanWidth, span };
  };

  const open = (task: TaskInterface) => {
    if (!wasDragged()) void setTaskId(task.id);
  };

  const toggle = (task: TaskInterface) => {
    const completed = !task.completed;
    void timeline.save({
      task,
      optimistic: (current) => (timeline.hideDone && completed ? undefined : withOverride(current, { completed })),
      run: () => TaskService.toggleComplete({ taskId: task.id, completed }),
    });
  };

  const isEmpty = groups.length === 0 && dayWidth > 0 && timeline.loaded && !loading;
  const background = <TimelineBackground window={window} dayWidth={dayWidth} now={now} />;

  return (
    <div data-testid="task-timeline" data-loading={loading} className="bg-card flex w-full flex-col rounded-lg border">
      <TaskTimelineToolbar timeline={timeline} headerControl={headerControl} />
      <div
        data-testid="task-timeline-grid"
        data-window-start={formatLocalDate(window.start)}
        data-day-width={dayWidth}
        className="w-full overflow-x-auto rounded-b-lg"
      >
        <div className="flex min-w-full flex-col max-md:min-w-[720px]">
          <TaskTimelineHeader
            window={window}
            zoom={timeline.zoom}
            dayWidth={dayWidth}
            now={now}
            lanesRef={lanesRef}
            hasLeftColumn={hasLeftColumn}
            onCollapseAll={() => setCollapsed(new Set(projects.map(({ key }) => key)))}
            onExpandAll={() => setCollapsed(new Set())}
          />
          {groups.map(({ key, relationship, rows }) => {
            const isCollapsed = !!relationship && collapsed.has(key);
            return (
              <Fragment key={key}>
                {relationship && (
                  <div className="flex border-b last:border-b-0">
                    <div className={LEFT_CELL}>
                      <SectionHeader level={3}>
                        <button
                          type="button"
                          data-testid={`task-timeline-group-${key}`}
                          aria-expanded={!isCollapsed}
                          className="w-full cursor-pointer text-start max-md:min-h-[44px]"
                          onClick={() => toggleGroup(key)}
                        >
                          <span className="block truncate">
                            {t(`entities.${relationship.module().name}`, { count: 2 })}
                          </span>
                          {isCollapsed && (
                            <span className="text-muted-foreground block text-xs font-normal">
                              {t("task.timeline.open", { count: countOpen(rows.flatMap(({ bars }) => bars)) })}
                            </span>
                          )}
                        </button>
                      </SectionHeader>
                    </div>
                    <div className={LANES_CELL}>{background}</div>
                  </div>
                )}
                {!isCollapsed &&
                  rows.map(({ row, bars, lanes }) => (
                    <TaskTimelineRow
                      key={row.key}
                      row={row}
                      relationship={relationship}
                      bars={bars}
                      lanes={lanes}
                      window={window}
                      dayWidth={dayWidth}
                      now={now}
                      hasLeftColumn={hasLeftColumn}
                      drag={drag}
                      dragged={dragged}
                      dimmed={loading && !drag}
                      isSaving={timeline.isSaving}
                      handlers={handlers}
                      onOpen={open}
                      onToggle={toggle}
                    />
                  ))}
              </Fragment>
            );
          })}
          {isEmpty && (
            <div className="flex">
              {hasLeftColumn && <div className={LEFT_CELL} />}
              <div className={LANES_CELL}>
                {background}
                <p
                  data-testid="task-timeline-empty"
                  className="text-muted-foreground relative px-4 py-8 text-center text-xs"
                >
                  {t("task.timeline.empty")}
                </p>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
