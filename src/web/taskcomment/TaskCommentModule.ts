import type { ModuleFactory } from "@carlonicora/nextjs-jsonapi/core";
import { TASK_COMMENT_ENDPOINT } from "../../shared/todos.endpoints";
import { TODOS_MODULE_IDS } from "../../shared/todos.module.ids";
import { TaskComment } from "./data/TaskComment";

export const TaskCommentModule = (factory: ModuleFactory, options: { feature?: string } = {}) =>
  factory({
    name: TASK_COMMENT_ENDPOINT,
    model: TaskComment,
    moduleId: TODOS_MODULE_IDS.TaskComment,
    feature: options.feature,
  });
