"use client";

import { configureTodosUi } from "@carlonicora/nja-todos/web";
import { ProjectTaskSelector } from "@/features/project/components/ProjectTaskSelector";

configureTodosUi({
  selectors: { project: ProjectTaskSelector },
  useEditorProps: ({ scope }) => ({
    enableMentions: true,
    mentionSearchParams: scope ? { [scope.key]: scope.id } : {},
  }),
});

export function TodosUiSetup(): null {
  return null;
}
