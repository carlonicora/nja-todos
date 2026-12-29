import { diffDays } from "../timeline/timelineWindow";

/** A task's planned slot in the editor: both ends or neither. */
export type TaskSlot = { startsAt: Date; endsAt: Date } | { startsAt?: undefined; endsAt?: undefined };

/** The slot of a task or of the form's values. */
export const slotOf = ({ startsAt, endsAt }: { startsAt?: Date; endsAt?: Date }): TaskSlot =>
  startsAt && endsAt ? { startsAt, endsAt } : {};

const HOUR = 60 * 60 * 1000;

const minuteOfDay = (date: Date): number => date.getHours() * 60 + date.getMinutes();

/** `date` moved by the calendar days and the change in the time of day between `from` and `to`. Both are
 *  applied in one step, so a clock change on the way does not add its hour. */
function moveLike(date: Date, from: Date, to: Date): Date {
  return new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate() + diffDays(from, to),
    date.getHours(),
    date.getMinutes() + minuteOfDay(to) - minuteOfDay(from),
    date.getSeconds(),
    date.getMilliseconds(),
  );
}

/** What the editor does when one of the two fields changes. The pair stays whole: filling one end fills the
 *  other an hour apart, clearing one clears both, and the end follows the start. */
export function changeSlot(params: {
  previous: TaskSlot;
  field: "startsAt" | "endsAt";
  value: Date | undefined;
  endInError: boolean;
}): { slot: TaskSlot; endError: boolean } {
  const { previous, field, value, endInError } = params;
  if (!value) return { slot: {}, endError: false };

  if (field === "endsAt") {
    const startsAt = previous.startsAt ?? new Date(value.getTime() - HOUR);
    return { slot: { startsAt, endsAt: value }, endError: value <= startsAt };
  }

  const moved = previous.startsAt && !endInError ? moveLike(previous.endsAt, previous.startsAt, value) : undefined;
  const endsAt = moved && moved > value ? moved : new Date(value.getTime() + HOUR);
  return { slot: { startsAt: value, endsAt }, endError: false };
}
