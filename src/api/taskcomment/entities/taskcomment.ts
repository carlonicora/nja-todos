import {
  defineEntity,
  Entity,
  EntityDescriptor,
  ownerMeta,
  RelationshipDef,
  User,
} from "@carlonicora/nestjs-neo4jsonapi";
import type { TodosModuleConfig } from "../../config/todos.config";
import type { Task, TodosDescriptorOptions } from "../../task/entities/task";
import { taskMeta } from "../../task/entities/task.meta";
import { TASK_COMMENT_EDGE, taskCommentMeta } from "./taskcomment.meta";

export type TaskComment = Entity & { content: string; owner?: User; task?: Task };

/** Builds the TaskComment descriptor. Called inside TodosModule.forRoot, never at import time. */
export function buildTaskCommentDescriptor(
  config: TodosModuleConfig,
  options: TodosDescriptorOptions = {},
): EntityDescriptor<TaskComment, Record<string, RelationshipDef>> {
  return defineEntity<TaskComment>()({
    ...taskCommentMeta,
    ...(config.catalogue ? { description: config.catalogue.comment } : {}),
    fields: {
      content: {
        type: "string",
        required: true,
        kind: { type: "richtext" },
        excludeFromSearch: true,
        description: "The comment's rich-text body (BlockNote JSON).",
      },
    },
    relationships: {
      owner: {
        model: ownerMeta,
        direction: "out",
        relationship: "AUTHORED_BY",
        cardinality: "one",
        required: false,
        contextKey: "userId",
        immutable: true,
        description: "The user who wrote the comment.",
      },
      task: {
        model: taskMeta,
        direction: "in",
        relationship: TASK_COMMENT_EDGE,
        cardinality: "one",
        required: true,
        immutable: true,
        description: "The task this comment belongs to.",
      },
    },
    ...(options.isProjection ? { isProjection: true } : {}),
  });
}
