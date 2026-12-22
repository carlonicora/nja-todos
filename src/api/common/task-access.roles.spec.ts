import "reflect-metadata";
import {
  defineRbac,
  perm,
  RBAC_ROLES_CLS_KEY,
  RbacAccessRegistry,
  SecurityService,
  entityDescriptorRegistry,
  entityTenancyRegistry,
} from "@carlonicora/nestjs-neo4jsonapi";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TodosModuleConfig, TodosRelationshipConfig } from "../config/todos.config";
import { buildTaskDescriptor } from "../task/entities/task";
import { TaskRepository } from "../task/repositories/task.repository";
import { buildTaskAccessPredicate } from "./task-access";

// The library's real permission rule, not a mock: what a linked order opens to each kind of role.
const ORDER_MODULE = "11111111-1111-4111-8111-111111111111";
const READER = "role-reader";
const NO_READ = "role-no-read";
const OWN_ORDERS = "role-own-orders";

const order: TodosRelationshipConfig = {
  key: "order",
  model: { type: "orders", endpoint: "orders", nodeName: "order", labelName: "Order" },
  relationship: "RELATES_TO",
  direction: "out",
  cardinality: "many",
  access: "record",
};
const config: TodosModuleConfig = { relationships: [order], taskPath: () => "/x" };
const collapse = (text: string) =>
  text
    .replace(/\/\*.*?\*\//g, "")
    .replace(/\s+/g, " ")
    .trim();

describe("a task linked to an order, by role", () => {
  let clsValues: Record<string, unknown>;
  let security: SecurityService;

  const as = (roleId: string) => (clsValues[RBAC_ROLES_CLS_KEY] = [roleId]);

  const predicate = () =>
    collapse(
      buildTaskAccessPredicate({
        config,
        taskAlias: "task",
        userAlias: "currentUser",
        ownerEdge: "CREATED_BY",
        assigneeEdge: "ASSIGNED_TO",
        securityService: security,
      }),
    );

  const recordListQuery = async () => {
    const neo4j = {
      bindsRequestContext: true,
      initQuery: vi.fn(() => ({ query: "", queryParams: {} })),
      readMany: vi.fn().mockResolvedValue([]),
    };
    const cls = { get: (key: string) => clsValues[key] };
    const repo = new TaskRepository(neo4j as any, security, cls as any, buildTaskDescriptor(config), config);
    await repo.findByLinked({ key: "order", relatedId: "o1" });
    return collapse(neo4j.readMany.mock.calls[0][0].query);
  };

  beforeEach(() => {
    clsValues = { userId: "u1", companyId: "c1" };
    security = new SecurityService({} as any, { get: (key: string) => clsValues[key] } as any, {} as any);
    RbacAccessRegistry.configure({
      rbac: defineRbac<any>({
        [ORDER_MODULE]: {
          default: [],
          [READER]: [perm.read],
          [NO_READ]: [perm.create],
          [OWN_ORDERS]: [perm.read("created-by")],
        },
      } as any) as any,
      moduleIds: { Order: ORDER_MODULE },
    });
    vi.spyOn(RbacAccessRegistry, "compiledAlternatives").mockImplementation(
      ({ alias, path }) =>
        `EXISTS { MATCH (${alias})-[:PATH_${path.replace("-", "_")}]->(:User {id: $currentUserId}) }`,
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
    RbacAccessRegistry.reset();
    // buildTaskDescriptor registers Task in registries every spec of the worker shares.
    entityTenancyRegistry.unregister("Task");
    entityDescriptorRegistry.unregister("tasks");
  });

  it("opens to a role that reads every order", async () => {
    as(READER);
    expect(predicate()).toContain("(task_access_0:Order) WHERE true }");
    expect(await recordListQuery()).toContain("(linked:Order {id: $relatedId}) WHERE true }");
  });

  it("stays hidden from a role without Read on orders", async () => {
    as(NO_READ);
    expect(predicate()).toContain("(task_access_0:Order) WHERE false }");
    expect(await recordListQuery()).toContain("(linked:Order {id: $relatedId}) WHERE false }");
  });

  it("opens only through the orders a limited role reads", async () => {
    as(OWN_ORDERS);
    const rule = (alias: string) => `(EXISTS { MATCH (${alias})-[:PATH_created_by]->(:User {id: $currentUserId}) })`;
    expect(predicate()).toContain(`(task_access_0:Order) WHERE ${rule("task_access_0")} }`);
    expect(await recordListQuery()).toContain(`(linked:Order {id: $relatedId}) WHERE ${rule("linked")} }`);
  });
});
