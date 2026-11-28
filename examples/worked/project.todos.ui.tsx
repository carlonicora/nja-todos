"use client";

import { configureTodosUi } from "@carlonicora/nja-todos/web";
import { ProjectTaskSelector } from "@/features/project/components/ProjectTaskSelector";

configureTodosUi({ selectors: { project: ProjectTaskSelector } });

export function TodosUiSetup(): null {
  return null;
}
