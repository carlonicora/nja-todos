import type { DataMeta } from "@carlonicora/nestjs-neo4jsonapi";
import type { DynamicModule, ForwardReference, Type } from "@nestjs/common";
import type { Task } from "../task/entities/task";

export interface TodosRelationshipConfig {
  key: string; // relationship key on the Task entity, e.g. "campaign"
  model: DataMeta; // linked entity's meta
  relationship: string; // Neo4j edge type
  direction: "in" | "out";
  cardinality: "one" | "many";
  required?: boolean; // default false
  immutable?: boolean; // set on create, refused with 400 when a later request changes it
  readOnly?: boolean; // never accepted from a request
  /** Read rule. "company": a task linked through this relationship is visible to every user of the company.
   *  "record": visible to the users who may read the linked record, by the library's own rule for its
   *  label (`SecurityService.recordAccess`); a linked record the reader may not read is left out of the
   *  task. Needs `cardinality: "many"`, and cannot be `immutable`.
   *  A function: returns a Cypher condition that starts with `WHERE`, true when `currentUser` may access `linked`.
   *  Omitted: the link grants no access. */
  access?: "company" | "record" | ((aliases: { linked: string; currentUser: string }) => string);
  /** The link exists for the read rule alone: not returned with the task, not writable, no list route.
   *  Needs `access`; excludes `required`, `immutable`, `readOnly` and `dtoKey`. */
  grantOnly?: boolean;
  dtoKey?: string;
  description?: string;
  reverse?: { name: string; description: string; cardinality?: "one" | "many" };
}

export type TodosRouteKind = "create" | "readOne" | "list" | "update" | "delete";

export interface TodosControllerDecorators {
  controller?: ClassDecorator[];
  routes?: Partial<Record<TodosRouteKind, MethodDecorator[]>>;
  /** Extra decorators for the list routes that name a linked entity, keyed by relationship key (added after routes.list). */
  relatedList?: Record<string, MethodDecorator[]>;
}

export interface TodosModuleConfig {
  relationships: TodosRelationshipConfig[];
  taskPath: (task: Task) => string; // path inside the app, starts with "/"
  /** Tasks have a planned start and end, for the web Timeline view. Default false: a task has neither field, and a
   *  request that sends one, or a date window, is refused. Set it as on the web. */
  timeline?: boolean;
  catalogue?: { task: string; comment: string }; // graph-catalogue descriptions
  decorators?: { task?: TodosControllerDecorators; comment?: TodosControllerDecorators };
  imports?: Array<Type<unknown> | DynamicModule | ForwardReference>;
}

/** The relationships that are links of the task: every configured one except those that only grant access. */
export const linkRelationships = (config: TodosModuleConfig): TodosRelationshipConfig[] =>
  config.relationships.filter((entry) => !entry.grantOnly);

export const TODOS_CONFIG = Symbol("TODOS_CONFIG");
export const TASK_DESCRIPTOR = Symbol("TASK_DESCRIPTOR");
export const TASK_COMMENT_DESCRIPTOR = Symbol("TASK_COMMENT_DESCRIPTOR");
