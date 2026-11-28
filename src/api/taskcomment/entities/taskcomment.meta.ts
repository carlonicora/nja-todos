import type { DataMeta } from "@carlonicora/nestjs-neo4jsonapi";
import { TASK_COMMENT_ENDPOINT } from "../../../shared/todos.endpoints";

export const taskCommentMeta: DataMeta = {
  type: TASK_COMMENT_ENDPOINT,
  endpoint: TASK_COMMENT_ENDPOINT,
  nodeName: "taskcomment",
  labelName: "TaskComment",
};

/** The task-to-comment edge: the TaskComment descriptor's `task` relationship and the hand-written reads. */
export const TASK_COMMENT_EDGE = "HAS_COMMENT";
