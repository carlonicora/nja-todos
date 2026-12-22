import type { SecurityService } from "@carlonicora/nestjs-neo4jsonapi";
import { beforeEach, describe, expect, it, vi, type Mocked } from "vitest";
import type { TodosRelationshipConfig } from "../config/todos.config";
import { buildTaskAccessPredicate } from "./task-access";

const orderMeta = { type: "orders", endpoint: "orders", nodeName: "order", labelName: "Order" };
const timeEntryMeta = { type: "time-entries", endpoint: "time-entries", nodeName: "timeentry", labelName: "TimeEntry" };
const teamMeta = { type: "teams", endpoint: "teams", nodeName: "team", labelName: "Team" };
const projectMeta = { type: "projects", endpoint: "projects", nodeName: "project", labelName: "Project" };

const order: TodosRelationshipConfig = {
  key: "order",
  model: orderMeta,
  relationship: "RELATES_TO",
  direction: "out",
  cardinality: "many",
  access: "record",
};
const timeEntry: TodosRelationshipConfig = {
  key: "timeEntry",
  model: timeEntryMeta,
  relationship: "FOR_TASK",
  direction: "in",
  cardinality: "many",
  access: "record",
  grantOnly: true,
};

const collapse = (text: string) => text.replace(/\s+/g, " ").trim();

describe("buildTaskAccessPredicate", () => {
  let security: Mocked<Pick<SecurityService, "recordAccess">>;

  const predicate = (relationships: TodosRelationshipConfig[]) =>
    collapse(
      buildTaskAccessPredicate({
        config: { relationships, taskPath: () => "/x" },
        taskAlias: "task",
        userAlias: "currentUser",
        ownerEdge: "CREATED_BY",
        assigneeEdge: "ASSIGNED_TO",
        securityService: security as unknown as SecurityService,
      }),
    );

  beforeEach(() => {
    security = { recordAccess: vi.fn(() => "RULE") };
  });

  it("admits the owner and the assignee", () => {
    expect(predicate([])).toBe(
      "EXISTS { MATCH (task)-[:CREATED_BY]->(currentUser) } OR EXISTS { MATCH (task)-[:ASSIGNED_TO]->(currentUser) }",
    );
  });

  it('asks the library for access "record", with related: true', () => {
    expect(predicate([order])).toContain("OR EXISTS { MATCH (task)-[:RELATES_TO]->(task_access_0:Order) WHERE RULE }");
    expect(security.recordAccess).toHaveBeenCalledWith({
      label: "Order",
      alias: "task_access_0",
      action: "read",
      related: true,
    });
  });

  it("follows an incoming grantOnly edge", () => {
    expect(predicate([order, timeEntry])).toContain(
      "OR EXISTS { MATCH (task)<-[:FOR_TASK]-(task_access_1:TimeEntry) WHERE RULE }",
    );
  });

  it('keeps "company" and function access as they are', () => {
    const cypher = predicate([
      {
        key: "team",
        model: teamMeta,
        relationship: "IN_TEAM",
        direction: "out",
        cardinality: "one",
        access: "company",
      },
      {
        key: "project",
        model: projectMeta,
        relationship: "PART_OF",
        direction: "out",
        cardinality: "one",
        access: ({ linked, currentUser }) => `WHERE (${currentUser})-[:MEMBER_OF]->(${linked})`,
      },
    ]);
    expect(cypher).toContain("OR EXISTS { MATCH (task)-[:IN_TEAM]->(:Team) }");
    expect(cypher).toContain(
      "OR EXISTS { MATCH (task)-[:PART_OF]->(task_access_1:Project) WHERE (currentUser)-[:MEMBER_OF]->(task_access_1) }",
    );
    expect(security.recordAccess).not.toHaveBeenCalled();
  });
});
