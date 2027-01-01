"use client";

import { Checkbox } from "@carlonicora/nextjs-jsonapi/components";
import { cn, formatLocalDate } from "@carlonicora/nextjs-jsonapi/core";
import { useTranslations } from "next-intl";
import type { TaskInterface } from "../../data/TaskInterface";
import type { useTimelineDrag } from "../../hooks/useTimelineDrag";
import type { ProjectColorClasses } from "../../timeline/projectColor";
import { type BarLayout, MIN_HANDLE_SPAN } from "../../timeline/timelineLayout";
import { isTaskOverdue } from "../../utils/isTaskOverdue";

/** Px above the first lane and below the last one, and half the space between two bars. */
const LANE_PADDING = 4;
/** A bar (h-8) and the space around it. It follows the text size: 36 px with a root font of 14 px. */
const LANE_HEIGHT = `(2rem + ${2 * LANE_PADDING}px)`;

export const laneTop = (lane: number) => `calc(${lane} * ${LANE_HEIGHT} + ${LANE_PADDING}px)`;
export const lanesHeight = (lanes: number) => `calc(${lanes} * ${LANE_HEIGHT} + ${2 * LANE_PADDING}px)`;

const HANDLE_WIDTH = 6;
/** Where the checkbox can be drawn, from the bar's start: 7 to 21 px with a root font of 14 px, 8 to 24 px with 16 px. */
const CHECK_START = 7;
const CHECK_END = 24;

type TaskTimelineBarProps = {
  bar: BarLayout;
  color: ProjectColorClasses;
  now: Date;
  /** Update on this task: without it there is no checkbox, no handle and no drag. */
  canEdit: boolean;
  /** A save runs on this task. */
  saving: boolean;
  /** The bar answers dates that are being replaced. */
  dimmed: boolean;
  /** This task is being dragged: its handles stay, however narrow it gets. */
  dragging: boolean;
  handlers: ReturnType<typeof useTimelineDrag>["handlers"];
  onOpen: (task: TaskInterface) => void;
  onToggle: (task: TaskInterface) => void;
};

export function TaskTimelineBar({
  bar,
  color,
  now,
  canEdit,
  saving,
  dimmed,
  dragging,
  handlers,
  onOpen,
  onToggle,
}: TaskTimelineBarProps) {
  const t = useTranslations();
  const { task, span } = bar;

  const draggable = canEdit && !task.completed && !saving;
  const hasHandles = draggable && span.kind === "slot" && (dragging || bar.spanWidth >= MIN_HANDLE_SPAN);
  const spanStart = bar.spanLeft - bar.left;
  // A bar that grew to the left of its days can have the start handle on the checkbox.
  const handleOnCheck =
    hasHandles && !bar.clippedStart && spanStart < CHECK_END && spanStart + HANDLE_WIDTH > CHECK_START;

  return (
    <div
      role="button"
      tabIndex={0}
      data-testid={`task-timeline-bar-${task.id}`}
      data-start-day={formatLocalDate(span.startDay)}
      data-end-day={formatLocalDate(span.endDay)}
      data-kind={span.kind}
      className={cn(
        "focus-visible:ring-ring absolute flex h-8 cursor-pointer items-center gap-1.5 overflow-hidden rounded-md px-2 text-xs outline-none select-none focus-visible:ring-2",
        color.bar,
        draggable && (dragging ? "cursor-grabbing" : "cursor-grab"),
        task.completed && "opacity-75",
        dimmed && "pointer-events-none opacity-50",
      )}
      style={{ insetInlineStart: bar.left, width: bar.width, top: laneTop(bar.lane) }}
      {...(draggable ? handlers(task, span, "move") : {})}
      onClick={() => onOpen(task)}
      onKeyDown={(event) => {
        if (event.key !== "Enter" || dimmed) return;
        event.preventDefault();
        onOpen(task);
      }}
    >
      <span
        aria-hidden
        className={cn("absolute inset-y-0 rounded-md", color.span)}
        style={{ insetInlineStart: spanStart, width: bar.spanWidth }}
      />
      {canEdit && (
        <span
          // Over the start handle: a click on the box always completes the task.
          className="relative z-30 flex"
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => event.stopPropagation()}
          onKeyDown={(event) => event.stopPropagation()}
        >
          <Checkbox
            data-testid="task-timeline-bar-check"
            aria-label={t("task.buttons.completed")}
            checked={task.completed}
            disabled={saving || dimmed}
            onCheckedChange={() => onToggle(task)}
            // White on every tint, as in the reference; the enlarged hit area stays off the start handle.
            className={cn(
              "border-muted-foreground/50 not-data-checked:bg-background dark:not-data-checked:bg-background after:inset-x-0",
              // The handle under the box can still be taken above and below it.
              handleOnCheck && "after:inset-y-0 max-md:after:inset-y-0",
            )}
          />
        </span>
      )}
      {isTaskOverdue(task, now) && (
        <span aria-hidden className="bg-destructive relative size-1.5 shrink-0 rounded-full" />
      )}
      <span className={cn("relative min-w-0 truncate", task.completed && "line-through")} title={task.name}>
        {task.name}
      </span>
      {hasHandles && !bar.clippedStart && (
        <span
          aria-hidden
          data-testid="task-timeline-bar-handle-start"
          className="absolute inset-y-0 z-20 cursor-ew-resize"
          style={{ insetInlineStart: spanStart, width: HANDLE_WIDTH }}
          {...handlers(task, span, "start")}
        />
      )}
      {hasHandles && !bar.clippedEnd && (
        <span
          aria-hidden
          data-testid="task-timeline-bar-handle-end"
          className="absolute inset-y-0 z-20 cursor-ew-resize"
          style={{ insetInlineStart: spanStart + bar.spanWidth - HANDLE_WIDTH, width: HANDLE_WIDTH }}
          {...handlers(task, span, "end")}
        />
      )}
    </div>
  );
}
