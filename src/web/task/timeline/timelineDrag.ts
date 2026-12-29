import type { TaskInterface } from "../data/TaskInterface";
import { dueDateAsLocal } from "../utils/dueDate";
import type { TaskSpan } from "./taskSpan";
import { addDays, diffDays, TimelineWindow } from "./timelineWindow";

export type DragMode = "move" | "start" | "end";
/** What a drop saves: both ends of a slot, or the due date of a task without one. */
export type DragChange =
  { startsAt: Date; endsAt: Date; dueDate?: undefined } | { dueDate: Date; startsAt?: undefined; endsAt?: undefined };

type DraggableTask = Pick<TaskInterface, "startsAt" | "endsAt" | "dueDate">;

/** The dates after a drag of `days` local days. Undefined when nothing changes or the end would not be after
 *  the start. */
export function dragResult(params: { task: DraggableTask; mode: DragMode; days: number }): DragChange | undefined {
  const { task, mode, days } = params;
  if (days === 0) return undefined;

  if (task.startsAt && task.endsAt) {
    const startsAt = mode === "end" ? task.startsAt : addDays(task.startsAt, days);
    const endsAt = mode === "start" ? task.endsAt : addDays(task.endsAt, days);
    return endsAt > startsAt ? { startsAt, endsAt } : undefined;
  }

  if (task.dueDate && mode === "move") return { dueDate: addDays(dueDateAsLocal(task.dueDate), days) };
  return undefined;
}

/** The nearest number of days the drag may go: one day of the span stays inside the window, and an edge
 *  stops one step before the end would no longer be after the start. */
export function clampDragDays(params: {
  task: DraggableTask;
  span: TaskSpan;
  mode: DragMode;
  days: number;
  window: TimelineWindow;
}): number {
  const { task, span, mode, days, window } = params;
  const first = diffDays(window.start, span.startDay);
  const last = diffDays(window.start, span.endDay);
  const lastIndex = window.days - 1;

  let min = -Infinity;
  let max = Infinity;
  if (mode === "move") {
    min = -last;
    max = lastIndex - first;
  } else if (mode === "start") {
    max = Math.min(last, lastIndex) - first;
  } else {
    min = Math.max(first, 0) - last;
  }

  // `+ 0` turns -0 into 0.
  let clamped = Math.min(Math.max(days, min), max) + 0;
  if (mode === "move") return clamped;

  while (clamped !== 0 && !dragResult({ task, mode, days: clamped })) clamped -= Math.sign(clamped);
  return clamped;
}
