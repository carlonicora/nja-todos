/**
 * A due date is a calendar day (`type: "date"`). The model reads the API's `YYYY-MM-DD` with
 * `new Date(...)`, which JavaScript parses as UTC midnight: west of UTC that instant is the evening
 * of the day before in local time. These two helpers are the only way the package reads the day.
 */

/** The due date's calendar day as `YYYY-MM-DD`, read in UTC (where the model put it). */
export function dueDateDay(dueDate: Date): string {
  return dueDate.toISOString().slice(0, 10);
}

/** The same calendar day at local midnight: what a local date formatter and a date picker are given.
 *  A day picked from it goes back to the API through `formatLocalDate`, unchanged. */
export function dueDateAsLocal(dueDate: Date): Date {
  return new Date(dueDate.getUTCFullYear(), dueDate.getUTCMonth(), dueDate.getUTCDate());
}
