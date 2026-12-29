"use client";

import { useCurrentUserContext } from "@carlonicora/nextjs-jsonapi/contexts";
import { Action, cn } from "@carlonicora/nextjs-jsonapi/core";
import { InboxIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { ComponentProps, Fragment, Suspense } from "react";
import type { TodosWebRelationshipConfig } from "../../../config/todos.config";
import { TodosModules } from "../../../todos.modules";
import type { TimelineDragState } from "../../hooks/useTimelineDrag";
import type { TimelineTasks } from "../../hooks/useTimelineTasks";
import { projectColor } from "../../timeline/projectColor";
import type { TaskSpan } from "../../timeline/taskSpan";
import { NO_PROJECT_KEY, TimelineRow } from "../../timeline/timelineGroups";
import type { BarLayout } from "../../timeline/timelineLayout";
import { LANE_HEIGHT, LANE_PADDING, TaskTimelineBar } from "./TaskTimelineBar";
import { LANES_CELL, LEFT_CELL, TimelineBackground, useShortDay } from "./TaskTimelineHeader";

/** A dragged bar's new first and last day: a leaf, because the date formatter may suspend. */
function DragDates({ span }: { span: TaskSpan }) {
  const shortDay = useShortDay();
  const [first, last] = [shortDay(span.startDay), shortDay(span.endDay)];
  return <>{first === last ? first : `${first} – ${last}`}</>;
}

type TaskTimelineRowProps = Pick<
  ComponentProps<typeof TaskTimelineBar>,
  "dimmed" | "handlers" | "onOpen" | "onToggle"
> &
  Pick<TimelineTasks, "window" | "now" | "isSaving"> & {
    row: TimelineRow;
    relationship?: TodosWebRelationshipConfig;
    /** The row's bars, laid out without the running drag: no lane moves under the pointer. */
    bars: BarLayout[];
    lanes: number;
    dayWidth: number;
    hasLeftColumn: boolean;
    drag: TimelineDragState;
    /** Where the running drag puts this bar. */
    dragged: (bar: BarLayout) => BarLayout;
  };

export function TaskTimelineRow({
  row,
  relationship,
  bars,
  lanes,
  window,
  dayWidth,
  now,
  hasLeftColumn,
  drag,
  dragged,
  isSaving,
  ...barProps
}: TaskTimelineRowProps) {
  const t = useTranslations();
  const { hasPermissionToModule } = useCurrentUserContext();

  const color = projectColor(row.recordId);
  const Icon = row.key === NO_PROJECT_KEY ? InboxIcon : relationship?.module().icon;
  const label = row.key === NO_PROJECT_KEY ? t("task.timeline.no_project") : row.label;

  return (
    <div data-testid={`task-timeline-row-${row.key}`} className="flex border-b last:border-b-0">
      {hasLeftColumn && (
        <div className={`${LEFT_CELL} flex items-center gap-2`}>
          <span className={cn("flex size-7 shrink-0 items-center justify-center rounded-full", color.bar)}>
            {Icon && <Icon className="text-muted-foreground size-4" />}
          </span>
          <div className="min-w-0">
            <div className="truncate text-sm" title={label}>
              {label}
            </div>
            <div className="text-muted-foreground text-xs">
              {t("task.timeline.open", { count: bars.filter((bar) => !bar.task.completed).length })}
            </div>
          </div>
        </div>
      )}
      <div className={LANES_CELL} style={{ minHeight: lanes * LANE_HEIGHT + 2 * LANE_PADDING }}>
        <TimelineBackground window={window} dayWidth={dayWidth} now={now} />
        {bars.map((resting) => {
          const { task } = resting;
          const dragging = drag?.taskId === task.id;
          const bar = dragging ? dragged(resting) : resting;
          return (
            <Fragment key={task.id}>
              <TaskTimelineBar
                bar={bar}
                color={color}
                now={now}
                // Update is checked on the task itself, the same way the editor checks it.
                canEdit={hasPermissionToModule({ module: TodosModules.Task, action: Action.Update, data: task })}
                saving={isSaving(task.id)}
                dragging={dragging}
                {...barProps}
              />
              {dragging && (
                // Beside the bar, not in it: the bar clips its children.
                <span
                  className="bg-card text-muted-foreground pointer-events-none absolute z-30 rounded-sm px-1 text-xs whitespace-nowrap"
                  style={{ insetInlineStart: bar.left, top: bar.lane * LANE_HEIGHT + LANE_PADDING - 16 }}
                >
                  <Suspense fallback={null}>
                    <DragDates span={bar.span} />
                  </Suspense>
                </span>
              )}
            </Fragment>
          );
        })}
      </div>
    </div>
  );
}
