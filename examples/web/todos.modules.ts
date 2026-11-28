import { TaskCommentModule, TaskModule } from "@carlonicora/nja-todos/web/core";
import { moduleFactory } from "@/config/moduleFactory";

// Spread into the object your bootstrapper registers, under exactly these two keys.
export const todosModules = {
  Task: TaskModule(moduleFactory, { pageUrl: "/tasks" }),
  TaskComment: TaskCommentModule(moduleFactory),
};
