"use client";

import { Button } from "@carlonicora/nextjs-jsonapi/components";
import { useCurrentUserContext } from "@carlonicora/nextjs-jsonapi/contexts";
import { Action } from "@carlonicora/nextjs-jsonapi/core";
import { useTranslations } from "next-intl";
import { getTodosConfig } from "../../../config/todos.config";
import { getTodosUiConfig } from "../../../config/todos.ui.config";
import { TodosModules } from "../../../todos.modules";
import { NewTaskDefaults, useTaskContext } from "../../contexts/TaskContext";

/** Opens the editor on a new task, seeded with `defaults` (a function is asked at the click); the provider's scope
 *  prefills its link. Hidden when a required `one` link can be neither prefilled by the scope nor picked with a picker
 *  or selector the app injected: the editor could never create that task. */
export function TaskCreateButton({ defaults }: { defaults?: NewTaskDefaults | (() => NewTaskDefaults) } = {}) {
  const t = useTranslations();
  const { setNewTask, scope } = useTaskContext();
  const { hasPermissionToModule } = useCurrentUserContext();

  if (!hasPermissionToModule({ module: TodosModules.Task, action: Action.Create })) return null;

  // One picker for every link can pick any of them.
  const { linkPicker, selectors = {} } = getTodosUiConfig();
  const unpickable = getTodosConfig().relationships.some(
    (relationship) =>
      !linkPicker &&
      relationship.required &&
      relationship.cardinality === "one" &&
      !relationship.readOnly &&
      relationship.key !== scope?.key &&
      !selectors[relationship.key],
  );
  if (unpickable) return null;

  return (
    <Button
      data-testid="task-create"
      size="sm"
      onClick={() => setNewTask(typeof defaults === "function" ? defaults() : defaults)}
      variant={`outline`}
    >
      {t(`task.create`)}
    </Button>
  );
}
