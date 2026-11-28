"use client";

import { TaskEditor, TaskListContainer, TaskProvider, useTaskDeepLink } from "@carlonicora/nja-todos/web";
import type { TaskScope } from "@carlonicora/nja-todos/web/core";

function ProjectTaskDeepLink({ scope }: { scope: TaskScope }): null {
  useTaskDeepLink({ scope });
  return null;
}

export function ProjectTasksScreen({ projectId }: { projectId: string }) {
  const scope: TaskScope = { key: "project", id: projectId };

  return (
    <TaskProvider scope={scope}>
      <ProjectTaskDeepLink scope={scope} />
      <TaskListContainer scope={scope} />
      <TaskEditor />
    </TaskProvider>
  );
}
