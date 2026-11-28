import { TaskPriority } from "../../../shared/task.priority";

export const getTaskPrioritiesSelectOptions = (
  t: (key: string, values?: Record<string, unknown>) => string,
): { id: string; text: string }[] => {
  // Convert enum to array of values
  const priorities = Object.values(TaskPriority);

  return priorities.map((priority) => ({
    id: priority,
    text: t(`task.priorities`, { priority: priority }),
  }));
};
