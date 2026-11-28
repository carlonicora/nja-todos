"use client";

import { useI18nRouter, usePageUrlGenerator } from "@carlonicora/nextjs-jsonapi/client";
import { CommonDeleter } from "@carlonicora/nextjs-jsonapi/components";
import { useTranslations } from "next-intl";
import { getTodosConfig } from "../../../config/todos.config";
import { useTaskContext } from "../../contexts/TaskContext";
import { TaskInterface } from "../../data/TaskInterface";
import { TaskService } from "../../data/TaskService";

type TaskDeleterProps = {
  task: TaskInterface;
  onDeleted: () => void;
};

export function TaskDeleter({ task, onDeleted }: TaskDeleterProps) {
  const t = useTranslations();
  const router = useI18nRouter();
  const generateUrl = usePageUrlGenerator();
  const { scope } = useTaskContext();
  const pageUrl = getTodosConfig().pageUrl;

  // With a module page (`pageUrl`) an unscoped editor goes to it after a delete, as a360ai's deleter did
  // (`redirectTo`). A scoped editor sits on a record's own page (the campaign's tasks) and stays there.
  // Without `pageUrl` there is no module page, so no redirect (spec: "no redirect after delete").
  const redirectTo = pageUrl && !scope ? generateUrl({ page: pageUrl }) : undefined;

  return (
    <CommonDeleter
      testId="task-editor-delete"
      title={t("task.delete.title")}
      subtitle={t("task.delete.subtitle", { name: task.name })}
      description={<div className="text-destructive p-4 text-sm">{t("task.delete.description")}</div>}
      deleteFunction={() => TaskService.delete({ id: task.id })}
      // CommonDeleter skips `redirectTo` when `onSuccess` is set, so the redirect runs here, after the close.
      onSuccess={() => {
        onDeleted();
        if (redirectTo) router.push(redirectTo);
      }}
    />
  );
}
