"use client";

import { RoundPageContainer } from "@carlonicora/nextjs-jsonapi/components";
import { useCurrentUserContext } from "@carlonicora/nextjs-jsonapi/contexts";
import { Action, UserInterface } from "@carlonicora/nextjs-jsonapi/core";
import { ReactNode, useEffect, useState } from "react";
import { getTodosConfig, TaskScope } from "../../../config/todos.config";
import { TodosModules } from "../../../todos.modules";
import { EisenhowerMatrixBoardTab } from "../EisenhowerMatrixBoard";
import { TaskViewMode, TaskViewSwitcher } from "../filters/TaskViewSwitcher";
import { TasksList } from "../lists/TasksList";
import { TaskTimelineTab } from "../timeline/TaskTimeline";
import type { TaskNameBadges } from "../../hooks/useTaskTableStructure";

type TaskListContainerProps = {
  scope?: TaskScope;
  user?: UserInterface;
  /** Extra badges for a task, rendered after its name in the list's name column. */
  nameBadges?: TaskNameBadges;
  /** For use inside a record's page: no page container, and the view is kept in `?tasksView=`, because
   *  `?tab=` belongs to the page. */
  embedded?: boolean;
};

export function TaskListContainer({ scope, user, nameBadges, embedded }: TaskListContainerProps) {
  const { hasPermissionToModule } = useCurrentUserContext();
  const modes: TaskViewMode[] = user ? ["assigned", "created", "matrix"] : ["list", "matrix"];
  if (getTodosConfig().timeline) modes.push("timeline");
  const viewParam = embedded ? "tasksView" : "tab";
  // The view parameter is read from `window.location` once on mount (same shape as useTaskOverdueParam),
  // so this component is not a Next search-params consumer and needs no <Suspense> above it.
  // `mode` stays undefined until that read, so the first view mounted is the one the address names.
  const [mode, setMode] = useState<TaskViewMode | undefined>(undefined);

  useEffect(() => {
    const view = new URLSearchParams(window.location.search).get(viewParam) as TaskViewMode | null;
    setMode(view && modes.includes(view) ? view : modes[0]);
    // Mount only: the address is read once; later switches write it (handleModeChange).
  }, []);

  if (!hasPermissionToModule({ module: TodosModules.Task, action: Action.Read })) return null;

  const handleModeChange = (next: TaskViewMode) => {
    setMode(next);
    const url = new URL(window.location.href);
    url.searchParams.set(viewParam, next);
    window.history.replaceState(null, "", url.toString());
  };

  const inContainer = (content?: ReactNode) =>
    embedded ? (
      <div data-testid="task-list-embedded" className="flex w-full flex-col">
        {content}
      </div>
    ) : (
      <RoundPageContainer module={TodosModules.Task} fullWidth testId="page-task-list">
        {content}
      </RoundPageContainer>
    );

  if (!mode) return inContainer();

  const switcher = <TaskViewSwitcher value={mode} modes={modes} onChange={handleModeChange} />;

  return inContainer(
    mode === "matrix" ? (
      <EisenhowerMatrixBoardTab scope={scope} user={user} headerControl={switcher} />
    ) : mode === "timeline" ? (
      <TaskTimelineTab scope={scope} user={user} headerControl={switcher} />
    ) : (
      <TasksList
        key={mode}
        scope={scope}
        user={user}
        type={user ? (mode as "assigned" | "created") : undefined}
        fullWidth={!embedded}
        headerControl={switcher}
        nameBadges={nameBadges}
      />
    ),
  );
}
