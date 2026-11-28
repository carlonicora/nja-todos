import { formatLocalDate } from "@carlonicora/nextjs-jsonapi/core";
import { dueDateDay } from "./dueDate";

/**
 * The web copy of the API's "overdue" rule (`TASK_OVERDUE_RULE` in the task repository):
 * not completed, a due date, and that date strictly before today. Both sides are compared as
 * calendar dates (`YYYY-MM-DD`): the due date's own day (read in UTC, where the model put it) against
 * today's local day, so a task due today is not overdue at any time of the day, in any time zone.
 * `now` is undefined on the server render (useMountedNow): nothing is overdue until the clock is known.
 */
export function isTaskOverdue(task: { dueDate?: Date; completed: boolean }, now: Date | undefined): boolean {
  if (!task.dueDate || !now || task.completed) return false;
  return dueDateDay(task.dueDate) < formatLocalDate(now);
}
