"use client";

import { RoundPageContainer } from "@carlonicora/nextjs-jsonapi/components";
import { useCurrentUserContext } from "@carlonicora/nextjs-jsonapi/contexts";
import { Action, UserInterface } from "@carlonicora/nextjs-jsonapi/core";
import { useEffect, useState } from "react";
import { TaskScope } from "../../../config/todos.config";
import { TodosModules } from "../../../todos.modules";
import { EisenhowerMatrixBoardTab } from "../EisenhowerMatrixBoard";
import { TaskViewMode, TaskViewSwitcher } from "../filters/TaskViewSwitcher";
import { TasksList } from "../lists/TasksList";
import type { TaskNameBadges } from "../../hooks/useTaskTableStructure";

type TaskListContainerProps = {
  scope?: TaskScope;
  user?: UserInterface;
  /** Extra badges for a task, rendered after its name in the list's name column. */
  nameBadges?: TaskNameBadges;
};

export function TaskListContainer({ scope, user, nameBadges }: TaskListContainerProps) {
  const { hasPermissionToModule } = useCurrentUserContext();
  const modes: TaskViewMode[] = user ? ["assigned", "created", "matrix"] : ["list", "matrix"];
  // `?tab=` is read from `window.location` once on mount (same shape as useTaskOverdueParam),
  // so this component is not a Next search-params consumer and needs no <Suspense> above it.
  // `mode` stays undefined until that read, so the first view mounted is the one the address names.
  const [mode, setMode] = useState<TaskViewMode | undefined>(undefined);

  useEffect(() => {
    const tabParam = new URLSearchParams(window.location.search).get("tab") as TaskViewMode | null;
    setMode(tabParam && modes.includes(tabParam) ? tabParam : modes[0]);
    // Mount only: the address is read once; later switches write it (handleModeChange).
  }, []);

  if (!hasPermissionToModule({ module: TodosModules.Task, action: Action.Read })) return null;

  const handleModeChange = (next: TaskViewMode) => {
    setMode(next);
    const url = new URL(window.location.href);
    url.searchParams.set("tab", next);
    window.history.replaceState(null, "", url.toString());
  };

  if (!mode) return <RoundPageContainer module={TodosModules.Task} fullWidth testId="page-task-list" />;

  const switcher = <TaskViewSwitcher value={mode} modes={modes} onChange={handleModeChange} />;

  return (
    <RoundPageContainer module={TodosModules.Task} fullWidth testId="page-task-list">
      {mode === "matrix" ? (
        <EisenhowerMatrixBoardTab scope={scope} user={user} headerControl={switcher} />
      ) : (
        <TasksList
          key={mode}
          scope={scope}
          user={user}
          type={user ? (mode as "assigned" | "created") : undefined}
          fullWidth
          headerControl={switcher}
          nameBadges={nameBadges}
        />
      )}
    </RoundPageContainer>
  );
}
