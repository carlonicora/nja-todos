import type { ModuleFactory } from "@carlonicora/nextjs-jsonapi/core";
import { CircleCheckIcon } from "lucide-react";
import { TASK_ENDPOINT } from "../../shared/todos.endpoints";
import { TODOS_MODULE_IDS } from "../../shared/todos.module.ids";
import { Task } from "./data/Task";

export const TaskModule = (factory: ModuleFactory, options: { feature?: string; pageUrl?: string } = {}) =>
  factory({
    pageUrl: options.pageUrl,
    name: TASK_ENDPOINT,
    model: Task,
    moduleId: TODOS_MODULE_IDS.Task,
    feature: options.feature,
    icon: CircleCheckIcon,
  });
