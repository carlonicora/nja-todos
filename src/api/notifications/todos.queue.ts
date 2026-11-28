import { randomUUID } from "crypto";

/**
 * The package's BullMQ queue and job names. 07-queue-workers asks for members of the app's
 * `QueueId` enum and `JobName` constant; a package cannot add members to an app's enum (and the
 * library's `QueueId` is a closed TS enum), so the package exports these typed constants instead.
 * The rule's point holds: every registration, `@Processor` and `queue.add` reads these
 * constants, never a string literal.
 */
export const TODOS_QUEUE = "nja-todos";

export const TodosJobName = {
  TaskAssigned: "task_assigned",
  TaskCompleted: "task_completed",
  TaskCommentedOn: "task_commented_on",
} as const;

export type TodosJobNameValue = (typeof TodosJobName)[keyof typeof TodosJobName];

export interface TodosNotificationJobData {
  taskId: string;
  actorId: string;
  companyId: string;
  recipientId?: string;
  commentId?: string;
  /** The request's language (CLS `language`), copied when the job is added. Used for a recipient with no saved language. */
  language?: string;
}

/**
 * Options every registration of the queue spreads. A per-queue `defaultJobOptions` replaces the
 * global block of the library's QueueModule, so `removeOnComplete` / `removeOnFail` are restated.
 * `attempts: 1`: the job notifies, and a retry would notify again.
 */
export const TODOS_QUEUE_OPTIONS = {
  defaultJobOptions: {
    attempts: 1 as const,
    removeOnComplete: true as const,
    removeOnFail: { age: 3600 as const, count: 1000 as const },
  },
};

/** A unique job id; BullMQ refuses a custom id that contains a colon. */
export function todosJobId(name: TodosJobNameValue): string {
  return `${name}-${randomUUID()}`;
}
