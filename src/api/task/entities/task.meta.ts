import type { DataMeta } from "@carlonicora/nestjs-neo4jsonapi";
import { TASK_ENDPOINT } from "../../../shared/todos.endpoints";

export const taskMeta: DataMeta = {
  type: TASK_ENDPOINT,
  endpoint: TASK_ENDPOINT,
  nodeName: "task",
  labelName: "Task",
};
