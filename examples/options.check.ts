import type { TodosControllerDecorators, TodosModuleConfig, TodosRelationshipConfig } from "@carlonicora/nja-todos/api";
import type { TodosUiConfig } from "@carlonicora/nja-todos/web";
import type {
  TaskCommentModule,
  TaskModule,
  TodosWebConfig,
  TodosWebRelationshipConfig,
} from "@carlonicora/nja-todos/web/core";

type Exact<T, K extends readonly string[]> = [Exclude<keyof T, K[number]>] extends [never]
  ? [Exclude<K[number], keyof T>] extends [never]
    ? true
    : false
  : false;

export const DOCUMENTED_OPTIONS = {
  apiModule: ["relationships", "taskPath", "timeline", "catalogue", "decorators", "imports"],
  apiRelationship: [
    "key",
    "model",
    "relationship",
    "direction",
    "cardinality",
    "required",
    "immutable",
    "readOnly",
    "access",
    "grantOnly",
    "dtoKey",
    "description",
    "reverse",
  ],
  apiDecorators: ["controller", "routes", "relatedList"],
  webConfig: ["relationships", "taskPath", "pageUrl", "timeline"],
  webRelationship: ["key", "module", "cardinality", "required", "immutable", "readOnly", "dtoKey", "label", "project"],
  webUi: ["selectors", "useEditorProps", "linkPicker"],
  webTaskModule: ["feature", "pageUrl"],
  webTaskCommentModule: ["feature"],
} as const;

type D = typeof DOCUMENTED_OPTIONS;
export const OPTIONS_MATCH_TYPES: [
  Exact<TodosModuleConfig, D["apiModule"]>,
  Exact<TodosRelationshipConfig, D["apiRelationship"]>,
  Exact<TodosControllerDecorators, D["apiDecorators"]>,
  Exact<TodosWebConfig, D["webConfig"]>,
  Exact<TodosWebRelationshipConfig, D["webRelationship"]>,
  Exact<TodosUiConfig, D["webUi"]>,
  Exact<NonNullable<Parameters<typeof TaskModule>[1]>, D["webTaskModule"]>,
  Exact<NonNullable<Parameters<typeof TaskCommentModule>[1]>, D["webTaskCommentModule"]>,
] = [true, true, true, true, true, true, true, true];
