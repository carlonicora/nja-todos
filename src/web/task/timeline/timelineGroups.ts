import { getLinkedLabel, TaskScope, TodosWebRelationshipConfig } from "../../config/todos.config";
import type { TaskInterface } from "../data/TaskInterface";

export type TimelineRow = {
  key: string;
  recordId?: string;
  label: string;
  tasks: TaskInterface[];
};
export type TimelineGroup = { key: string; relationship?: TodosWebRelationshipConfig; rows: TimelineRow[] };

/** The group, and its one row, of the tasks linked to no visible project. */
export const NO_PROJECT_KEY = "none";
/** The group, and its one row, of a timeline without projects. */
export const SINGLE_ROW_KEY = "all";

const unnamedGroup = (key: string, tasks: TaskInterface[]): TimelineGroup => ({
  key,
  rows: [{ key, label: "", tasks }],
});

function projectRows(relationship: TodosWebRelationshipConfig, tasks: TaskInterface[]): TimelineRow[] {
  const rows = new Map<string, TimelineRow>();
  for (const task of tasks) {
    for (const record of task.relatedMany(relationship.key)) {
      const row = rows.get(record.id);
      if (row) {
        row.tasks.push(task);
        continue;
      }
      rows.set(record.id, {
        key: `${relationship.key}-${record.id}`,
        recordId: record.id,
        label: getLinkedLabel(relationship, record),
        tasks: [task],
      });
    }
  }
  return [...rows.values()].sort((a, b) => a.label.localeCompare(b.label));
}

/** One row per project record, grouped by link in the configured order, "no project" first. A task sits in
 *  the row of each of its projects. Without project links, or on a project record, everything is one row. */
export function groupTasks(params: {
  tasks: TaskInterface[];
  projects: TodosWebRelationshipConfig[];
  scope?: TaskScope;
}): TimelineGroup[] {
  const { tasks, projects, scope } = params;
  if (projects.length === 0 || projects.some((project) => project.key === scope?.key)) {
    return [unnamedGroup(SINGLE_ROW_KEY, tasks)];
  }

  const unlinked = tasks.filter((task) => projects.every((project) => task.relatedMany(project.key).length === 0));
  const groups = projects
    .map((relationship) => ({ key: relationship.key, relationship, rows: projectRows(relationship, tasks) }))
    .filter((group) => group.rows.length > 0);

  return unlinked.length > 0 ? [unnamedGroup(NO_PROJECT_KEY, unlinked), ...groups] : groups;
}
