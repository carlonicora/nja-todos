"use client";

import { errorToast } from "@carlonicora/nextjs-jsonapi/components";
import { showError } from "@carlonicora/nextjs-jsonapi/core";
import { useTranslations } from "next-intl";
import { useEffect } from "react";
import type { TaskScope } from "../../config/todos.config";
import { isNotFoundError } from "../../utils/isNotFoundError";
import { useRefreshOnTaskEditorClose, useTaskContext } from "../contexts/TaskContext";
import { TaskService } from "../data/TaskService";

const TASK_PARAM = "task";

/** Removes `task` from the address with `history.replaceState`, keeping every other search param and the hash.
 *  A no-op when the parameter is absent. */
function removeTaskParam() {
  const search = new URLSearchParams(window.location.search);
  if (!search.has(TASK_PARAM)) return;
  search.delete(TASK_PARAM);

  const next = search.toString();
  window.history.replaceState(null, "", `${window.location.pathname}${next ? `?${next}` : ""}${window.location.hash}`);
}

/**
 * Opens the task editor for `?task=<id>` once, on mount, and removes the parameter when the editor closes.
 *
 * The address is read from `window.location`, never `useSearchParams`, so no `<Suspense>` boundary is needed
 * (same shape as `useTaskOverdueParam`). A task outside `scope`, a missing one, or one of another company shows
 * "Task not found" and removes the parameter; the editor never opens.
 */
export function useTaskDeepLink(params?: { scope?: TaskScope }): void {
  const { showTask } = useTaskContext();
  const t = useTranslations();

  useEffect(() => {
    const taskId = new URLSearchParams(window.location.search).get(TASK_PARAM);
    if (!taskId) return;

    const notFound = () => {
      showError(t("task.messages.not_found"), { description: t("task.messages.not_found_description") });
      removeTaskParam();
    };

    TaskService.findOne({ id: taskId })
      .then((task) => {
        const scope = params?.scope;
        if (!scope || task.relatedMany(scope.key).some((entity) => entity.id === scope.id)) {
          showTask(task);
          return;
        }
        notFound();
      })
      .catch((error) => {
        if (isNotFoundError(error)) {
          notFound();
          return;
        }
        errorToast({ title: t("task.errors.load"), error });
        removeTaskParam();
      });
  }, []);

  useRefreshOnTaskEditorClose(() => removeTaskParam());
}
