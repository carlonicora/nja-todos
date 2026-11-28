import type { Task } from "../task/entities/task";
import type { TaskComment } from "../taskcomment/entities/taskcomment";

export interface TodosTaskEventPayload {
  task: Task;
  previous?: Task;
  actorId: string;
  companyId: string;
  changes: string[];
}

export interface TodosCommentEventPayload {
  /** The comment after the change; before it, for `deleted`. */
  comment: TaskComment;
  /** The comment before the change; present on `updated` only. */
  previous?: TaskComment;
  taskId: string;
  actorId: string;
  companyId: string;
  /** Names of the changed fields (`content` on `updated`); empty on `created` and `deleted`. */
  changes: string[];
}
