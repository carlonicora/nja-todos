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
import { linkRelationships, type TodosModuleConfig } from "../../config/todos.config";
import { TaskPriority } from "../../../shared/task.priority";
import { TODOS_MODULE_IDS } from "../../../shared/todos.module.ids";
import { taskMeta } from "./task.meta";

export type Task = Entity & {
  name: string;
  content?: string;
  priority?: TaskPriority;
  dueDate?: string;
  startsAt?: Date;
  endsAt?: Date;
  completed: boolean;
  owner?: User;
  assignee?: User;
  /** Computed: the task also has links the reader may not see. */
  hiddenLinks?: boolean;
  /** Configured relationships, by key. */
  [relationshipKey: string]: unknown;
};

const RESERVED_KEYS = ["owner", "assignee", "company"];

/** What a relationship that only grants access can never carry: none of it applies to a link nobody reads or writes. */
const GRANT_ONLY_EXCLUDES = ["required", "immutable", "readOnly", "dtoKey"] as const;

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
    if (entry.access === "record") {
      // The library filters a link per reader only when it is read as a list.
      if (entry.cardinality !== "many")
        throw new Error(`nja-todos: relationship "${entry.key}": access "record" needs cardinality "many"`);
      // A record hidden from the saver would make every links save look like a change of the link.
      if (entry.immutable)
        throw new Error(`nja-todos: relationship "${entry.key}": access "record" cannot be immutable`);
    }
    if (entry.grantOnly) {
      if (!entry.access) throw new Error(`nja-todos: relationship "${entry.key}": grantOnly needs access`);
      const excluded = GRANT_ONLY_EXCLUDES.find((option) => entry[option]);
      if (excluded)
        throw new Error(`nja-todos: relationship "${entry.key}": grantOnly cannot be combined with ${excluded}`);
    }
  }
}

/** The planned slot, with `timeline: true` only: without it no reader of the descriptor (the API, the assistant) knows it. */
const SLOT_FIELDS = {
  startsAt: {
    type: "datetime",
    sortable: true,
    description:
      "When the planned work starts. Set together with endsAt, and before it. Send an ISO 8601 instant with its offset.",
  },
  endsAt: {
    type: "datetime",
    sortable: true,
    description:
      "When the planned work ends. Set together with startsAt, and after it. Send an ISO 8601 instant with its offset.",
  },
} as const;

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
 * owner / assignee links and one relationship per configured entry, those that only grant access
 * left out. Called inside TodosModule.forRoot, never at import time.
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

  for (const entry of linkRelationships(config)) {
    relationships[entry.key] = {
      model: entry.model,
      direction: entry.direction,
      relationship: entry.relationship,
      cardinality: entry.cardinality,
      required: entry.required ?? false,
      // One list column per link: many links read as rows would multiply every task read.
      ...(entry.cardinality === "many" ? { readAs: "list" as const } : {}),
      ...(entry.immutable ? { immutable: true } : {}),
      ...(entry.readOnly ? { readOnly: true } : {}),
      ...(entry.dtoKey ? { dtoKey: entry.dtoKey } : {}),
      ...(entry.description ? { description: entry.description } : {}),
      ...(entry.reverse ? { reverse: entry.reverse } : {}),
    };
  }

  return defineEntity<Task>()({
    ...taskMeta,
    ...(config.catalogue
      ? {
          description: config.catalogue.task,
          chat: { summary: (data: Task) => data.name ?? data.id, textSearchFields: ["name"] },
        }
      : {}),
    fields: {
      name: { type: "string", required: true, sortable: true, description: "The task's short title." },
      content: {
        type: "string",
        kind: { type: "richtext" },
        // Another record's response may include its task: a reader without Read on Tasks gets the name, never the notes.
        restrictedTo: TODOS_MODULE_IDS.Task,
        description: "Rich-text notes (BlockNote JSON).",
      },
      priority: {
        type: "string",
        excludeFromSearch: true,
        description: "Priority: high, medium or low; absent when none.",
      },
      dueDate: { type: "date", sortable: true, description: "Calendar date the task is due." },
      ...(config.timeline ? SLOT_FIELDS : {}),
      completed: { type: "boolean", default: false, description: "Whether the task is done." },
    },
    computed: {
      // The column exists only when a relationship has access "record" (TaskRepository.buildReturnStatement).
      hiddenLinks: {
        compute: ({ record, name }) =>
          record.has(`${name}_hiddenLinks`) ? record.get(`${name}_hiddenLinks`) === true : false,
        meta: true,
      },
    },
    relationships,
    ...(options.isProjection ? { isProjection: true } : {}),
  });
}
