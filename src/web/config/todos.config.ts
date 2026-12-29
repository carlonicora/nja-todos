import type { ApiDataInterface, ModuleWithPermissions } from "@carlonicora/nextjs-jsonapi/core";
import type { TaskInterface, TaskLinkedEntity } from "../task/data/TaskInterface";

/** The linked record a task list or a new task is scoped to: a relationship key and the record id. */
export type TaskScope = { key: string; id: string };

export interface TodosWebRelationshipConfig {
  key: string;
  module: () => ModuleWithPermissions;
  cardinality: "one" | "many";
  required?: boolean;
  immutable?: boolean;
  readOnly?: boolean;
  dtoKey?: string;
  /** This link's records are projects: the timeline gives each one a row. */
  project?: boolean;
  /** The text that names a linked record of this type. Default: its `name`. */
  label?: (entity: ApiDataInterface) => string;
}

export function getLinkedLabel(relationship: TodosWebRelationshipConfig, entity: ApiDataInterface): string {
  if (relationship.label) return relationship.label(entity);
  return (entity as TaskLinkedEntity).name ?? "";
}

export interface TodosWebConfig {
  relationships: TodosWebRelationshipConfig[];
  /** The app path of a task's page. Undefined (no function, or no path for this task) hides "copy link". */
  taskPath?: (task: TaskInterface) => string | undefined;
  pageUrl?: string;
  /** Shows the Timeline view and the Start and End fields of the editor. Default false. Set it as on the API. */
  timeline?: boolean;
}

// Stored on globalThis so the CommonJS and ESM builds of the package share one configuration.
const KEY = Symbol.for("nja-todos.config");

export function configureTodos(config: TodosWebConfig): void {
  (globalThis as unknown as Record<symbol, unknown>)[KEY] = config;
}

export function getTodosConfig(): TodosWebConfig {
  const config = (globalThis as unknown as Record<symbol, unknown>)[KEY] as TodosWebConfig | undefined;
  if (!config) throw new Error("nja-todos: configureTodos() was not called");
  return config;
}

/** The links whose records are projects, in the configured order. */
export function getProjectRelationships(): TodosWebRelationshipConfig[] {
  return getTodosConfig().relationships.filter((relationship) => relationship.project);
}
