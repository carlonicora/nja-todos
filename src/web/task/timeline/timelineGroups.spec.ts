import type { ApiDataInterface, ModuleWithPermissions } from "@carlonicora/nextjs-jsonapi/core";
import { describe, expect, it } from "vitest";
import type { TodosWebRelationshipConfig } from "../../config/todos.config";
import type { TaskInterface } from "../data/TaskInterface";
import { groupTasks, NO_PROJECT_KEY, SINGLE_ROW_KEY } from "./timelineGroups";

const projectModule = () => ({}) as ModuleWithPermissions;
const order: TodosWebRelationshipConfig = {
  key: "order",
  module: projectModule,
  cardinality: "one",
  project: true,
  label: (entity) => `Order ${entity.id}`,
};
const job: TodosWebRelationshipConfig = {
  key: "job",
  module: projectModule,
  cardinality: "many",
  project: true,
};
const projects = [order, job];

const record = (id: string, name = id) => ({ id, name }) as unknown as ApiDataInterface;

function task(id: string, links: Record<string, ApiDataInterface[]> = {}): TaskInterface {
  return { id, name: id, relatedMany: (key: string) => links[key] ?? [] } as unknown as TaskInterface;
}

const shape = (groups: ReturnType<typeof groupTasks>) =>
  groups.map((group) => [group.key, group.rows.map((row) => [row.key, row.tasks.map((t) => t.id)])]);

describe("groupTasks", () => {
  const both = task("both", { order: [record("O1")], job: [record("W1", "Alpha")] });
  const accountOnly = task("accountOnly", { account: [record("A1")] });

  it("puts a task in the row of each of its projects, and the rest under no project", () => {
    const groups = groupTasks({ tasks: [both, accountOnly], projects });
    expect(shape(groups)).toEqual([
      [NO_PROJECT_KEY, [["none", ["accountOnly"]]]],
      ["order", [["order-O1", ["both"]]]],
      ["job", [["job-W1", ["both"]]]],
    ]);
    expect(groups[0].relationship).toBeUndefined();
    expect(groups[1].relationship).toBe(order);
    expect(groups[1].rows[0]).toMatchObject({ recordId: "O1", label: "Order O1" });
    expect(groups[2].rows[0]).toMatchObject({ recordId: "W1", label: "Alpha" });
  });

  it("puts a task whose only project is hidden from the reader under no project", () => {
    // The API leaves a record the reader cannot see out of the task's links, and only says that there is one.
    const hidden = { ...task("hidden", { job: [] }), hasHiddenLinks: true } as unknown as TaskInterface;
    expect(shape(groupTasks({ tasks: [hidden], projects }))).toEqual([[NO_PROJECT_KEY, [["none", ["hidden"]]]]]);
  });

  it("leaves out groups with no row", () => {
    expect(shape(groupTasks({ tasks: [task("w", { job: [record("W1")] })], projects }))).toEqual([
      ["job", [["job-W1", ["w"]]]],
    ]);
    expect(groupTasks({ tasks: [], projects })).toEqual([]);
  });

  it("orders rows by label and collects the tasks of one record in one row", () => {
    const tasks = [
      task("t1", { job: [record("W1", "Zulu"), record("W2", "Alpha")] }),
      task("t2", { job: [record("W1", "Zulu")] }),
    ];
    expect(shape(groupTasks({ tasks, projects }))).toEqual([
      [
        "job",
        [
          ["job-W2", ["t1"]],
          ["job-W1", ["t1", "t2"]],
        ],
      ],
    ]);
  });

  it("gives one row when no link is a project", () => {
    expect(shape(groupTasks({ tasks: [both, accountOnly], projects: [] }))).toEqual([
      [SINGLE_ROW_KEY, [["all", ["both", "accountOnly"]]]],
    ]);
  });

  it("gives one row on a project record, and groups on any other record", () => {
    const tasks = [both, accountOnly];
    expect(shape(groupTasks({ tasks, projects, scope: { key: "job", id: "W1" } }))).toEqual([
      [SINGLE_ROW_KEY, [["all", ["both", "accountOnly"]]]],
    ]);
    expect(groupTasks({ tasks, projects, scope: { key: "account", id: "A1" } })).toEqual(
      groupTasks({ tasks, projects }),
    );
  });
});
