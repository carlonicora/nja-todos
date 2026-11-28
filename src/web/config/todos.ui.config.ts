"use client";

import type { ComponentType } from "react";
import type { UseFormReturn } from "react-hook-form";
import type { TaskInterface } from "../task/data/TaskInterface";
import type { TaskScope, TodosWebRelationshipConfig } from "./todos.config";

const TODOS_UI_KEY = Symbol.for("nja-todos.ui");

export interface TaskRelationshipSelectorProps {
  form: UseFormReturn<any>;
  id: string;
  relationship: TodosWebRelationshipConfig;
  disabled?: boolean;
  onChange?: (value: unknown) => void;
}

export interface TodosUiConfig {
  selectors?: Record<string, ComponentType<TaskRelationshipSelectorProps>>;
  /** A hook: called unconditionally at the top of the notes editor, the comment editor and the comment list. */
  useEditorProps?: (context: { task?: TaskInterface; scope?: TaskScope }) => Record<string, unknown>;
}

const EMPTY: Record<string, unknown> = Object.freeze({});
const noEditorProps = () => EMPTY;

export function configureTodosUi(config: TodosUiConfig): void {
  (globalThis as any)[TODOS_UI_KEY] = config;
}

export function getTodosUiConfig(): TodosUiConfig {
  return ((globalThis as any)[TODOS_UI_KEY] as TodosUiConfig | undefined) ?? {};
}

/** The configured editor-props hook, or one returning {}. The configured hook is fixed at startup,
 *  so the same hook runs on every render. */
export function useTodosEditorProps(context: { task?: TaskInterface; scope?: TaskScope }): Record<string, unknown> {
  const hook = getTodosUiConfig().useEditorProps ?? noEditorProps;
  return hook(context);
}
