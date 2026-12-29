"use client";

import { useCurrentUserContext } from "@carlonicora/nextjs-jsonapi/contexts";
import { TaskProvider } from "../../contexts/TaskContext";
import { useTaskDeepLink } from "../../hooks/useTaskDeepLink";
import { TaskListContainer } from "../containers/TaskListContainer";
import { TaskEditor } from "../editors/TaskEditor";

function UserTaskDeepLink(): null {
  useTaskDeepLink();
  return null;
}

/** The current user's tasks across every linked record: views "Assigned", "Created", "Matrix" and
 *  "Timeline", the editor and `?task=<id>`. Unscoped, so a new task's links are picked with the selectors the app injected
 *  through `configureTodosUi({ selectors })`. Renders nothing without a current user. */
export function UserTasksScreen() {
  const { currentUser } = useCurrentUserContext();
  if (!currentUser) return null;

  return (
    <TaskProvider>
      <UserTaskDeepLink />
      <TaskListContainer user={currentUser} />
      <TaskEditor />
    </TaskProvider>
  );
}
