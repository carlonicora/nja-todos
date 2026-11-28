import { dueDateAsLocal } from "./dueDate";

export type EisenhowerQuadrant = "do" | "defer" | "delegate" | "delete";

function isWithinBusinessDays(dueDate: Date, days: number, now: Date): boolean {
  // Today's local calendar day against the due date's own calendar day (the model's UTC midnight),
  // both at local midnight, so a time zone west of UTC never moves the due date a day earlier.
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);

  const due = dueDateAsLocal(dueDate);

  if (due <= today) return true;

  let count = 0;
  const cursor = new Date(today);
  while (count < days) {
    cursor.setDate(cursor.getDate() + 1);
    const dayOfWeek = cursor.getDay();
    if (dayOfWeek !== 0 && dayOfWeek !== 6) {
      count++;
    }
  }

  return due <= cursor;
}

/** Pure: "today" is `now`, read once by the caller's render pass, never inside the helper. */
export function getEisenhowerQuadrant(
  priority: string | undefined,
  dueDate: Date | undefined,
  now: Date,
): EisenhowerQuadrant {
  const isImportant = priority === "high";
  const isUrgent = dueDate !== undefined && isWithinBusinessDays(dueDate, 3, now);

  if (isImportant && isUrgent) return "do";
  if (isImportant && !isUrgent) return "defer";
  if (!isImportant && isUrgent) return "delegate";
  return "delete";
}
