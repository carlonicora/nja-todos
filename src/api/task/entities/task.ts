import {
  assigneeMeta,
  defineEntity,
  Entity,
  EntityDescriptor,
  ownerMeta,
  RelationshipDef,
  User,
  userMeta,
} from "@carlonicora/nestjs-neo4jsonapi";
import type { TodosModuleConfig } from "../../config/todos.config";
import { TaskPriority } from "../../../shared/task.priority";
import { taskMeta } from "./task.meta";

export type Task = Entity & {
  name: string;
  content?: string;
  priority?: TaskPriority;
  dueDate?: string;
  completed: boolean;
  owner?: User;
  assignee?: User;
  /** Configured relationships, by key. */
  [relationshipKey: string]: unknown;
};

const RESERVED_KEYS = ["owner", "assignee", "company"];

function validateConfig(config: TodosModuleConfig): void {
  const seen = new Set<string>();
  for (const entry of config.relationships) {
    if (RESERVED_KEYS.includes(entry.key)) throw new Error(`nja-todos: relationship key "${entry.key}" is reserved`);
    if (seen.has(entry.key)) throw new Error(`nja-todos: relationship key "${entry.key}" is duplicated`);
    seen.add(entry.key);
    // GET users/:userId/tasks is the package's own route: a linked "users" list would collide with it.
    if (entry.model.endpoint === userMeta.endpoint)
      throw new Error(`nja-todos: relationship "${entry.key}" cannot link the users endpoint`);
    if (entry.readOnly && entry.immutable)
      throw new Error(`nja-todos: relationship "${entry.key}" cannot be both readOnly and immutable`);
  }
}

/** Options for a descriptor built outside TodosModule.forRoot. */
export type TodosDescriptorOptions = {
  /**
   * The descriptor is another view of a label TodosModule.forRoot owns (an app's copy that only a
   * tool such as generate-rbac-paths reads): it registers neither the label nor the type.
   */
  isProjection?: boolean;
};

/**
 * Builds the Task descriptor from the app's configuration: the fixed fields, the fixed
 * owner / assignee links and one relationship per configured entry. Called inside
 * TodosModule.forRoot, never at import time.
 */
export function buildTaskDescriptor(
  config: TodosModuleConfig,
  options: TodosDescriptorOptions = {},
): EntityDescriptor<Task, Record<string, RelationshipDef>> {
  validateConfig(config);

  const relationships: Record<string, RelationshipDef> = {
    owner: {
      model: ownerMeta,
      direction: "out",
      relationship: "CREATED_BY",
      cardinality: "one",
      required: false,
      contextKey: "userId",
      immutable: true,
      description: "The user who created the task.",
      ...(config.catalogue
        ? {
            reverse: { name: "createdTasks", description: "Tasks created by this user.", cardinality: "many" as const },
          }
        : {}),
    },
    assignee: {
      model: assigneeMeta,
      direction: "out",
      relationship: "ASSIGNED_TO",
      cardinality: "one",
      required: false,
      dtoKey: "assignee",
      description: "The user responsible for the task.",
      ...(config.catalogue
        ? {
            reverse: {
              name: "assignedTasks",
              description: "Tasks assigned to this user.",
              cardinality: "many" as const,
            },
          }
        : {}),
    },
  };

  for (const entry of config.relationships) {
    relationships[entry.key] = {
      model: entry.model,
      direction: entry.direction,
      relationship: entry.relationship,
      cardinality: entry.cardinality,
      required: entry.required ?? false,
      ...(entry.immutable ? { immutable: true } : {}),
      ...(entry.readOnly ? { readOnly: true } : {}),
      ...(entry.dtoKey ? { dtoKey: entry.dtoKey } : {}),
      ...(entry.description ? { description: entry.description } : {}),
      ...(entry.reverse ? { reverse: entry.reverse } : {}),
    };
  }

  return defineEntity<Task>()({
    ...taskMeta,
    ...(config.catalogue ? { description: config.catalogue.task } : {}),
    fields: {
      name: { type: "string", required: true, sortable: true, description: "The task's short title." },
      content: { type: "string", kind: { type: "richtext" }, description: "Rich-text notes (BlockNote JSON)." },
      priority: {
        type: "string",
        excludeFromSearch: true,
        description: "Priority: high, medium or low; absent when none.",
      },
      dueDate: { type: "date", sortable: true, description: "Calendar date the task is due." },
      completed: { type: "boolean", default: false, description: "Whether the task is done." },
    },
    relationships,
    ...(options.isProjection ? { isProjection: true } : {}),
  });
}
