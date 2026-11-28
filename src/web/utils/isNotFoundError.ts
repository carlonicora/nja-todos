function statusOf(error: unknown): number | undefined {
  const status = (error as { status?: unknown } | null | undefined)?.status;
  return typeof status === "number" ? status : undefined;
}

/** Opening a task (a row, a card, a deep link): a deleted task, one in another campaign or company and
 *  one the user may not see all answer one of these. */
export const NOT_FOUND_STATUSES: readonly number[] = [400, 403, 404];

/** READS only. True when the error thrown by `callApi` while opening a task means "not found" for this
 *  user (spec call 8: gone, or in another campaign or company). */
export function isNotFoundError(error: unknown): boolean {
  const status = statusOf(error);
  return status !== undefined && NOT_FOUND_STATUSES.includes(status);
}

/** SAVES only. True when a save failed because the task no longer exists (404): the editor closes and the
 *  list refreshes. Any other failure (400, 403, …) is an ordinary save error: the toast shows and the
 *  editor keeps the typed values. */
export function isTaskGoneError(error: unknown): boolean {
  return statusOf(error) === 404;
}
