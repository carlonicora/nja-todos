import type { TaskInterface } from "../data/TaskInterface";
import { dueDateAsLocal } from "../utils/dueDate";
import { startOfLocalDay } from "./timelineWindow";

/** The local days a task covers. Both are local midnights, inclusive. */
export type TaskSpan = { kind: "slot" | "due"; startDay: Date; endDay: Date };

/** The slot's days, else the due date's day, else nothing. A slot that ends at exactly 00:00 does not
 *  cover the day it ends on: its last day is the day of the last instant before the end. */
export function taskSpan(task: Pick<TaskInterface, "startsAt" | "endsAt" | "dueDate">): TaskSpan | undefined {
  if (task.startsAt && task.endsAt) {
    return {
      kind: "slot",
      startDay: startOfLocalDay(task.startsAt),
      endDay: startOfLocalDay(new Date(task.endsAt.getTime() - 1)),
    };
  }
  if (task.dueDate) {
    const day = dueDateAsLocal(task.dueDate);
    return { kind: "due", startDay: day, endDay: day };
  }
  return undefined;
}
