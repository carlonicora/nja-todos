import "reflect-metadata";
import { BadRequestException } from "@nestjs/common";
import {
  defineEntity,
  type Entity,
  entityDescriptorRegistry,
  entityTenancyRegistry,
  type Neo4jService,
  type SecurityService,
} from "@carlonicora/nestjs-neo4jsonapi";
import type { ClsService } from "nestjs-cls";
import { afterEach, beforeEach, describe, expect, it, vi, type Mocked } from "vitest";
import type { TodosModuleConfig, TodosRelationshipConfig } from "../../config/todos.config";
import { buildTaskDescriptor } from "../entities/task";
import { TaskRepository, type TaskWindow } from "./task.repository";

const projectMeta = { type: "projects", endpoint: "projects", nodeName: "project", labelName: "Project" };
const sourceMeta = { type: "sources", endpoint: "sources", nodeName: "source", labelName: "Source" };
const tagMeta = { type: "tags", endpoint: "tags", nodeName: "tag", labelName: "Tag" };
const teamMeta = { type: "teams", endpoint: "teams", nodeName: "team", labelName: "Team" };
const parentMeta = { type: "parents", endpoint: "parents", nodeName: "parent", labelName: "Parent" };

const orderMeta = { type: "orders", endpoint: "orders", nodeName: "order", labelName: "Order" };

const project: TodosRelationshipConfig = {
  key: "project",
  model: projectMeta,
  relationship: "PART_OF",
  direction: "out",
  cardinality: "one",
  required: true,
  immutable: true,
};
const source: TodosRelationshipConfig = {
  key: "source",
  model: sourceMeta,
  relationship: "DERIVED_FROM",
  direction: "out",
  cardinality: "one",
  readOnly: true,
};
const tags: TodosRelationshipConfig = {
  key: "tags",
  model: tagMeta,
  relationship: "TAGGED",
  direction: "out",
  cardinality: "many",
};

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
  model: { type: "time-entries", endpoint: "time-entries", nodeName: "timeentry", labelName: "TimeEntry" },
  relationship: "FOR_TASK",
  direction: "in",
  cardinality: "many",
  access: "record",
  grantOnly: true,
};

const collapse = (text: string) => text.replace(/\s+/g, " ").trim();

describe("TaskRepository", () => {
  let neo4j: Mocked<
    Pick<Neo4jService, "initQuery" | "readOne" | "readMany" | "readScalars" | "writeOne" | "validateRelatedNodes">
  > & {
    bindsRequestContext: true;
  };
  let clsValues: Record<string, unknown>;
  let cls: Mocked<Pick<ClsService, "get">>;
  let security: Mocked<Pick<SecurityService, "userHasAccess" | "recordAccess" | "recordAccessApplies" | "runAsSystem">>;

  const build = (relationships: TodosRelationshipConfig[], timeline = true) => {
    const config: TodosModuleConfig = { relationships, taskPath: () => "/x", timeline };
    const descriptor = buildTaskDescriptor(config);
    const repo = new TaskRepository(neo4j as any, security as any, cls as any, descriptor, config);
    return { repo, descriptor, config };
  };

  beforeEach(() => {
    neo4j = {
      bindsRequestContext: true,
      initQuery: vi.fn(() => ({ query: "", queryParams: { companyId: "c1", currentUserId: "u1" } }) as any),
      readOne: vi.fn() as any,
      readMany: vi.fn().mockResolvedValue([]),
      readScalars: vi.fn().mockResolvedValue([]) as any,
      writeOne: vi.fn() as any,
      validateRelatedNodes: vi.fn().mockResolvedValue(undefined),
    };
    clsValues = { companyId: "c1", userId: "u1", isAutomatedJob: undefined };
    cls = { get: vi.fn((key: string) => clsValues[key]) as any };
    security = {
      userHasAccess: vi.fn(({ validator }) => (cls.get("isAutomatedJob") ? "" : validator())),
      recordAccess: vi.fn(({ label }) => `/*rbac:${label}*/ true`),
      recordAccessApplies: vi.fn(() => false),
      runAsSystem: vi.fn((fn) => fn()) as any,
    };
  });

  afterEach(() => {
    for (const label of ["Task", "Project", "Source", "Tag", "Team", "Parent", "Order"])
      entityTenancyRegistry.unregister(label);
    entityDescriptorRegistry.unregister("tasks");
    entityDescriptorRegistry.unregister("orders");
    entityDescriptorRegistry.unregister("order-views");
  });

  const lastRead = () => (neo4j.readMany.mock.calls.at(-1)![0] as any).query as string;

  describe("the slot of a write", () => {
    const sent = { startsAt: "2026-12-07 09:30:00", endsAt: "2026-12-07T11.5+01" };
    const written = { startsAt: "2026-12-07T09:30:00.000Z", endsAt: "2026-12-07T10:30:00.000Z" };
    const params = () => neo4j.writeOne.mock.calls.at(-1)![0].queryParams!;

    it.each(["create", "put", "patch"] as const)("%s writes every ISO form as a full instant", async (method) => {
      const { repo } = build([]);
      await repo[method]({ id: "t1", name: "A", completed: false, ...sent });
      expect(params()).toMatchObject(written);
    });

    it("leaves a cleared end, and a value that is not a date, as they are", async () => {
      const { repo } = build([]);
      await repo.patch({ id: "t1", startsAt: null, endsAt: "tomorrow" });
      expect(params()).toMatchObject({ endsAt: "tomorrow" });
      expect(params().startsAt ?? null).toBeNull();
    });
  });

  describe("findFiltered", () => {
    it("defaults to open tasks, cursor, company scope and priority order", async () => {
      const { repo } = build([project, source, tags]);
      await repo.findFiltered({});
      const cypher = lastRead();
      expect(cypher).toContain("task.completed = false");
      expect(cypher).toContain("{CURSOR}");
      expect(cypher).toContain("$companyId IS NULL");
      expect(cypher).toContain("CASE task.priority WHEN 'high' THEN 1");
      expect(neo4j.readMany).toHaveBeenCalledTimes(1);
    });

    it("applies the completed filter", async () => {
      const { repo } = build([project, source, tags]);
      await repo.findFiltered({ completedFilter: "completed" });
      expect(lastRead()).toContain("task.completed = true");
      await repo.findFiltered({ completedFilter: "overdue" });
      expect(lastRead()).toContain(
        "task.completed = false AND task.dueDate IS NOT NULL AND date(task.dueDate) < date()",
      );
      await repo.findFiltered({ completedFilter: "all" });
      const all = lastRead();
      expect(all).not.toContain("task.completed = false");
      expect(all).not.toContain("task.completed = true");
      expect(all).not.toContain("date(task.dueDate) < date()");
    });

    it("filters priority and term with parameters", async () => {
      const { repo } = build([project, source, tags]);
      await repo.findFiltered({ filterPriority: ["high"], term: "hand" });
      const call = neo4j.readMany.mock.calls.at(-1)![0];
      expect(call.query).toContain("task.priority IN $filterPriority");
      expect(call.queryParams.filterPriority).toEqual(["high"]);
      expect(call.query).toContain("toLower(task.name) CONTAINS toLower($term)");
      expect(call.queryParams.term).toBe("hand");
    });
  });

  describe("findByLinked", () => {
    it("matches the configured out edge with a parameter", async () => {
      const { repo } = build([project, source, tags]);
      await repo.findByLinked({ key: "project", relatedId: "p1" });
      const call = neo4j.readMany.mock.calls.at(-1)![0];
      expect(call.query).toContain("(task)-[:PART_OF]->(:Project {id: $relatedId})");
      expect(call.queryParams.relatedId).toBe("p1");
    });

    it("matches an in edge", async () => {
      const { repo } = build([
        { key: "parent", model: parentMeta, relationship: "HAS_TASK", direction: "in", cardinality: "one" },
      ]);
      await repo.findByLinked({ key: "parent", relatedId: "p1" });
      expect(lastRead()).toContain("(task)<-[:HAS_TASK]-(:Parent {id: $relatedId})");
    });

    it.each([
      ["out", "(task)-[:RELATES_TO]->(linked:Order {id: $relatedId})"],
      ["in", "(task)<-[:RELATES_TO]-(linked:Order {id: $relatedId})"],
    ] as const)("lists by a record link (%s) only when the user can read that record", async (direction, hop) => {
      const { repo } = build([{ ...order, direction }]);
      await repo.findByLinked({ key: "order", relatedId: "o1" });
      expect(collapse(lastRead())).toContain(`WHERE EXISTS { MATCH ${hop} WHERE /*rbac:Order*/ true }`);
      expect(security.recordAccess).toHaveBeenCalledWith({
        label: "Order",
        alias: "linked",
        action: "read",
        related: true,
      });
    });

    it("refuses an unknown key", async () => {
      const { repo } = build([project, source, tags]);
      for (const key of ["nope", "owner", "assignee"]) {
        await expect(repo.findByLinked({ key, relatedId: "p1" })).rejects.toBeInstanceOf(BadRequestException);
      }
    });
  });

  describe("findByUser", () => {
    it("lists assigned tasks, or created ones", async () => {
      const { repo } = build([project, source, tags]);
      await repo.findByUser({ userId: "u2" });
      expect(lastRead()).toContain("(task)-[:ASSIGNED_TO]->(:User {id: $userId})");
      await repo.findByUser({ userId: "u2", creator: true });
      expect(lastRead()).toContain("(task)-[:CREATED_BY]->(:User {id: $userId})");
    });

    it("takes the owner and assignee edge types from the descriptor", async () => {
      const config: TodosModuleConfig = { relationships: [project], taskPath: () => "/x" };
      const descriptor = buildTaskDescriptor(config);
      (descriptor.relationships.owner as any).relationship = "MADE_BY";
      (descriptor.relationships.assignee as any).relationship = "GIVEN_TO";
      const repo = new TaskRepository(neo4j as any, security as any, cls as any, descriptor, config);
      await repo.findByUser({ userId: "u2" });
      const assigned = lastRead();
      expect(assigned).toContain("(task)-[:GIVEN_TO]->(:User {id: $userId})");
      expect(assigned).toContain("EXISTS { MATCH (task)-[:MADE_BY]->(currentUser) }");
      expect(assigned).toContain("OR EXISTS { MATCH (task)-[:GIVEN_TO]->(currentUser) }");
      await repo.findByUser({ userId: "u2", creator: true });
      expect(lastRead()).toContain("(task)-[:MADE_BY]->(:User {id: $userId})");
      expect(lastRead()).not.toMatch(/CREATED_BY|ASSIGNED_TO/);
    });
  });

  describe("the date window", () => {
    const window = { windowFrom: "2026-12-04", windowTo: "2027-01-14" };
    type Window = TaskWindow;
    const lists: Array<[string, (repo: TaskRepository, params: Window) => Promise<unknown>]> = [
      ["findFiltered", (repo, params) => repo.findFiltered(params)],
      ["findByUser", (repo, params) => repo.findByUser({ ...params, userId: "u2" })],
      ["findByLinked", (repo, params) => repo.findByLinked({ ...params, key: "project", relatedId: "p1" })],
    ];
    const RULE = "EXISTS { MATCH (task)-[:CREATED_BY]->(currentUser) }";

    it.each(lists)("%s keeps the tasks of the window, after the read rule and before the page", async (_n, list) => {
      const { repo } = build([project, source, tags]);
      await list(repo, window);
      const call = neo4j.readMany.mock.calls.at(-1)![0];
      const cypher = collapse(call.query);
      expect(call.queryParams).toMatchObject(window);
      expect(cypher).toContain("task.startsAt < datetime($windowTo) + duration({days: 2})");
      expect(cypher).toContain("task.endsAt >= datetime($windowFrom) - duration({days: 1})");
      expect(cypher).toContain("task.dueDate >= date($windowFrom) AND task.dueDate <= date($windowTo)");
      expect(cypher.indexOf(RULE)).toBeGreaterThanOrEqual(0);
      expect(cypher.indexOf("$windowFrom")).toBeGreaterThan(cypher.indexOf(RULE));
      expect(cypher.indexOf("{CURSOR}")).toBeGreaterThan(cypher.lastIndexOf("$windowTo"));
    });

    it.each(lists)("%s without a window has no window clause", async (_n, list) => {
      const { repo } = build([project, source, tags]);
      await list(repo, {});
      const cypher = collapse(lastRead());
      expect(cypher).not.toContain("$windowFrom");
      expect(cypher).not.toContain("$windowTo");
      expect(cypher).toContain(RULE);
      expect(cypher).toContain("{CURSOR}");
    });

    it.each(lists)("%s joins the window to the other filters as one condition", async (_n, list) => {
      const { repo } = build([project, source, tags]);
      await list(repo, { ...window, completedFilter: "all", filterPriority: ["high"], term: "x" } as Window);
      const cypher = collapse(lastRead());
      expect(cypher).toMatch(/(WHERE|AND) \( \(task\.startsAt IS NOT NULL/);
      expect(cypher).toMatch(/date\(\$windowTo\)\) \) (WITH task WHERE|AND) task\.priority IN \$filterPriority/);
      expect(cypher).not.toMatch(/WHERE (WHERE|AND)\b/);
    });
  });

  it("onModuleInit indexes the start of the slot and the due date", async () => {
    const { repo } = build([project, source, tags]);
    // The library's own part looks up the stored full-text index.
    Object.assign(neo4j, { read: vi.fn().mockResolvedValue({ records: [] }) });
    await repo.onModuleInit();
    const queries = neo4j.writeOne.mock.calls.map(([call]) => call.query);
    expect(queries).toContain("CREATE INDEX task_starts_at IF NOT EXISTS FOR (task:Task) ON (task.startsAt)");
    expect(queries).toContain("CREATE INDEX task_due_date IF NOT EXISTS FOR (task:Task) ON (task.dueDate)");
  });

  it("onModuleInit does not index the start without the timeline", async () => {
    const { repo } = build([project], false);
    Object.assign(neo4j, { read: vi.fn().mockResolvedValue({ records: [] }) });
    await repo.onModuleInit();
    const queries = neo4j.writeOne.mock.calls.map(([call]) => call.query);
    expect(queries.filter((query) => query.includes("startsAt"))).toEqual([]);
    expect(queries).toContain("CREATE INDEX task_due_date IF NOT EXISTS FOR (task:Task) ON (task.dueDate)");
  });

  describe("findTask", () => {
    it("reads by id", async () => {
      const { repo } = build([project, source, tags]);
      neo4j.readOne.mockResolvedValue({ id: "t1" } as any);
      await expect(repo.findTask({ taskId: "t1" })).resolves.toEqual({ id: "t1" });
      const call = neo4j.readOne.mock.calls.at(-1)![0] as any;
      expect(call.queryParams.searchValue).toBe("t1");
      expect(call.query).toContain("{id: $searchValue}");
    });
  });

  describe("read rule", () => {
    const team: TodosRelationshipConfig = {
      key: "team",
      model: teamMeta,
      relationship: "IN_TEAM",
      direction: "out",
      cardinality: "one",
      access: "company",
    };
    const memberProject: TodosRelationshipConfig = {
      ...project,
      access: ({ linked, currentUser }) => `WHERE (${currentUser})-[:MEMBER_OF]->(${linked})`,
    };
    const ruleRepo = () => build([team, memberProject, source]).repo;

    const reads: Array<[string, (repo: TaskRepository) => Promise<unknown>, string | undefined, "one" | "many"]> = [
      ["findTask", (repo) => repo.findTask({ taskId: "t1" }), undefined, "one"],
      ["findFiltered", (repo) => repo.findFiltered({}), "task.completed = false", "many"],
      [
        "findByLinked",
        (repo) => repo.findByLinked({ key: "project", relatedId: "p1" }),
        "(task)-[:PART_OF]->(:Project {id: $relatedId})",
        "many",
      ],
      [
        "findByUser",
        (repo) => repo.findByUser({ userId: "u2" }),
        "(task)-[:ASSIGNED_TO]->(:User {id: $userId})",
        "many",
      ],
    ];

    const cypherOf = async (read: (repo: TaskRepository) => Promise<unknown>, kind: "one" | "many") => {
      const repo = ruleRepo();
      await read(repo);
      expect(security.userHasAccess).toHaveBeenCalledTimes(1);
      const mock = kind === "one" ? neo4j.readOne : neo4j.readMany;
      return collapse((mock.mock.calls.at(-1)![0] as any).query as string);
    };

    it.each(reads)(
      "%s places the rule after the company scope and before its filters",
      async (_n, read, filter, kind) => {
        const cypher = await cypherOf(read, kind);
        const scope = cypher.indexOf("$companyId IS NULL");
        const rule = cypher.indexOf(
          "WITH task, company, currentUser WHERE EXISTS { MATCH (task)-[:CREATED_BY]->(currentUser) }",
        );
        expect(scope).toBeGreaterThanOrEqual(0);
        expect(rule).toBeGreaterThan(scope);
        if (filter) expect(cypher.indexOf(filter)).toBeGreaterThan(rule);
      },
    );

    it.each(reads)("%s: the creator sees the task", async (_n, read, _f, kind) => {
      expect(await cypherOf(read, kind)).toContain("EXISTS { MATCH (task)-[:CREATED_BY]->(currentUser) }");
    });

    it.each(reads)("%s: the assignee sees the task", async (_n, read, _f, kind) => {
      expect(await cypherOf(read, kind)).toContain("OR EXISTS { MATCH (task)-[:ASSIGNED_TO]->(currentUser) }");
    });

    it.each(reads)("%s: a relationship with access: company admits a third user", async (_n, read, _f, kind) => {
      expect(await cypherOf(read, kind)).toContain("OR EXISTS { MATCH (task)-[:IN_TEAM]->(:Team) }");
    });

    it.each(reads)("%s: an access function admits only through its condition", async (_n, read, _f, kind) => {
      expect(await cypherOf(read, kind)).toContain(
        "OR EXISTS { MATCH (task)-[:PART_OF]->(task_access_1:Project) WHERE (currentUser)-[:MEMBER_OF]->(task_access_1) }",
      );
    });

    it.each(reads)("%s: no user in context fails closed", async (_n, read, _f, kind) => {
      clsValues.userId = undefined;
      const cypher = await cypherOf(read, kind);
      expect(cypher).toContain("WITH task, company WHERE false");
      expect(cypher).not.toContain("CREATED_BY]->(currentUser)");
    });

    it.each(reads)(
      "%s: no user in context stays valid Cypher (no WHERE right after WHERE false)",
      async (_n, read, _f, kind) => {
        clsValues.userId = undefined;
        const cypher = await cypherOf(read, kind);
        // The closed rule ends with a WITH, so the read's own WHERE / AND starts a new clause.
        expect(cypher).toContain("WITH task, company WHERE false WITH task, company ");
        expect(cypher).not.toMatch(/WHERE false\s+(WHERE|AND)\b/);
      },
    );

    it.each(["completed", "overdue", "all", undefined])(
      "findFiltered with no user and completedFilter %s never chains two WHEREs",
      async (completedFilter) => {
        clsValues.userId = undefined;
        const { repo } = build([project, source, tags]);
        await repo.findFiltered({ completedFilter, filterPriority: ["high"], term: "x" });
        const cypher = collapse(lastRead());
        expect(cypher).not.toMatch(/WHERE false\s+(WHERE|AND)\b/);
        expect(cypher).toMatch(/WHERE false WITH task, company /);
      },
    );

    it.each(reads)("%s: an automated job applies no rule", async (_n, read, _f, kind) => {
      clsValues.isAutomatedJob = true;
      const cypher = await cypherOf(read, kind);
      expect(cypher).not.toContain("CREATED_BY]->(currentUser)");
      expect(cypher).not.toContain("WHERE false");
    });

    it("a third user does not see it through creator or assignee", () => {
      const { repo } = build([project, source, tags]);
      expect(collapse((repo as any).buildUserHasAccess())).toBe(
        "WITH task, company, currentUser WHERE EXISTS { MATCH (task)-[:CREATED_BY]->(currentUser) } OR EXISTS { MATCH (task)-[:ASSIGNED_TO]->(currentUser) } WITH task, company, currentUser",
      );
    });

    it("a relationship with no access admits nobody", () => {
      expect((ruleRepo() as any).buildUserHasAccess()).not.toContain("DERIVED_FROM");
    });

    it("an access function that does not return a WHERE clause is refused", () => {
      const { repo } = build([
        team,
        { ...project, access: ({ linked }) => `MATCH (currentUser)-[:MEMBER_OF]->(${linked})` },
        source,
      ]);
      expect(() => (repo as any).buildUserHasAccess()).toThrow(
        /nja-todos: access of "project" must return a WHERE clause/,
      );
    });

    it("the rule opens with WITH, never WHERE", () => {
      const repo = ruleRepo();
      expect((repo as any).buildUserHasAccess().trim().startsWith("WITH ")).toBe(true);
      clsValues.userId = undefined;
      expect((repo as any).buildUserHasAccess().trim().startsWith("WITH ")).toBe(true);
      clsValues.isAutomatedJob = true;
      expect((repo as any).buildUserHasAccess()).toBe("");
    });
  });

  describe("links and assignee go through the generic patch", () => {
    it("replaceLinks patches only the keys passed", async () => {
      const { repo } = build([project, source, tags]);
      const patch = vi.spyOn(repo, "patch").mockResolvedValue(undefined);
      await repo.replaceLinks({ taskId: "t1", links: { tags: ["g1"] } });
      expect(patch).toHaveBeenCalledWith({ id: "t1", tags: ["g1"] });
    });

    it("replaceLinks refuses immutable, readOnly and unknown keys", async () => {
      const { repo } = build([project, source, tags]);
      vi.spyOn(repo, "patch").mockResolvedValue(undefined);
      await expect(repo.replaceLinks({ taskId: "t1", links: { project: ["p2"] } })).rejects.toThrow(/immutable/);
      await expect(repo.replaceLinks({ taskId: "t1", links: { source: ["s1"] } })).rejects.toThrow(/readOnly/);
      await expect(repo.replaceLinks({ taskId: "t1", links: { nope: ["x"] } })).rejects.toThrow(/unknown/);
    });

    it("setAssignee and clearAssignee", async () => {
      const { repo } = build([project, source, tags]);
      const patch = vi.spyOn(repo, "patch").mockResolvedValue(undefined);
      await repo.setAssignee({ taskId: "t1", assigneeId: "u2" });
      expect(patch).toHaveBeenLastCalledWith({ id: "t1", assignee: "u2" });
      await repo.clearAssignee({ taskId: "t1" });
      expect(patch).toHaveBeenLastCalledWith({ id: "t1", assignee: [] });
    });
  });

  describe("setCompleted", () => {
    it("takes the write lock before checking the stored value", async () => {
      const { repo, descriptor } = build([project, source, tags]);
      const patch = vi.spyOn(repo, "patch");
      neo4j.writeOne.mockResolvedValueOnce({ id: "t1" } as any);
      await expect(repo.setCompleted({ taskId: "t1", completed: true })).resolves.toBe(true);
      expect(neo4j.initQuery).toHaveBeenCalledWith({ serialiser: descriptor.model });
      expect(neo4j.writeOne).toHaveBeenCalledTimes(1);
      const call = neo4j.writeOne.mock.calls[0][0] as any;
      const cypher: string = call.query;
      expect(cypher).toContain("$companyId IS NULL");
      expect(cypher).toContain("SET task.completedLock = datetime()");
      expect(cypher).toContain("WHERE coalesce(task.completed, false) <> $completed");
      expect(cypher.indexOf("SET task.completedLock = datetime()")).toBeLessThan(
        cypher.indexOf("WHERE coalesce(task.completed, false) <> $completed"),
      );
      expect(call.queryParams.searchValue).toBe("t1");
      expect(call.queryParams.completed).toBe(true);
      expect(patch).not.toHaveBeenCalled();
    });

    it("reports false when the value did not change", async () => {
      const { repo } = build([project, source, tags]);
      neo4j.writeOne.mockResolvedValueOnce(null as any);
      await expect(repo.setCompleted({ taskId: "t1", completed: true })).resolves.toBe(false);
    });
  });

  describe("deleteWithComments", () => {
    it("deletes the task and its comments in one write", async () => {
      const { repo, descriptor } = build([project, source, tags]);
      await repo.deleteWithComments({ taskId: "t1" });
      expect(neo4j.initQuery).toHaveBeenCalledWith({ serialiser: descriptor.model });
      expect(neo4j.writeOne).toHaveBeenCalledTimes(1);
      const call = neo4j.writeOne.mock.calls[0][0] as any;
      expect(call.query).toContain("OPTIONAL MATCH (task)-[:HAS_COMMENT]->(taskcomment:TaskComment)");
      expect(call.query).toContain("FOREACH (comment IN comments | DETACH DELETE comment)");
      expect(call.query).toContain("DETACH DELETE task");
      expect(call.query).toContain("$searchValue");
      expect(call.query).toContain("$companyId IS NULL");
      expect(call.queryParams.searchValue).toBe("t1");
    });
  });

  describe("setReadOnlyLink", () => {
    it("checks the ids against the company before writing", async () => {
      const { repo, descriptor } = build([project, source, tags]);
      await repo.setReadOnlyLink({ taskId: "t1", key: "source", ids: ["s1"] });
      expect(neo4j.validateRelatedNodes).toHaveBeenCalledWith({ nodes: [{ id: "s1", label: "Source" }] });
      expect(neo4j.validateRelatedNodes.mock.invocationCallOrder[0]).toBeLessThan(
        neo4j.writeOne.mock.invocationCallOrder[0],
      );
      expect(neo4j.initQuery).toHaveBeenCalledWith({ serialiser: descriptor.model });
      const cypher: string = (neo4j.writeOne.mock.calls[0][0] as any).query;
      expect(cypher).toContain("WHERE EXISTS { (new)-[:BELONGS_TO]->(:Company {id: $companyId}) }");
      expect(cypher).toContain("-[rel:DERIVED_FROM]->");
      expect(cypher).toContain("SET task.updatedAt = datetime()");
    });

    it("refuses a key that is not readOnly", async () => {
      const { repo } = build([project, source, tags]);
      await expect(repo.setReadOnlyLink({ taskId: "t1", key: "project", ids: ["p1"] })).rejects.toThrow(/not readOnly/);
      expect(neo4j.writeOne).not.toHaveBeenCalled();
    });
  });

  it("lists and opens a task whose creator or assignee user is gone", async () => {
    const { repo } = build([project, source, tags]);
    neo4j.readMany.mockResolvedValue([
      { id: "t1", name: "A", completed: false, owner: undefined, assignee: undefined },
    ] as any);
    neo4j.readOne.mockResolvedValue({
      id: "t1",
      name: "A",
      completed: false,
      owner: undefined,
      assignee: undefined,
    } as any);
    await expect(repo.findFiltered({})).resolves.toHaveLength(1);
    await expect(repo.findTask({ taskId: "t1" })).resolves.toMatchObject({
      id: "t1",
      owner: undefined,
      assignee: undefined,
    });
    for (const call of [...neo4j.readMany.mock.calls, ...neo4j.readOne.mock.calls]) {
      const cypher: string = (call[0] as any).query;
      // owner and assignee are optional: never a plain MATCH on CREATED_BY or ASSIGNED_TO.
      // `OPTIONAL MATCH` and the read rule's `EXISTS { MATCH … }` subqueries filter nothing out.
      expect(cypher).not.toMatch(/(^|[^L{] )MATCH \(task\)-\[:(CREATED_BY|ASSIGNED_TO)\]/m);
    }
  });

  describe("a linked id from another company", () => {
    it.each([
      [
        "create",
        (repo: TaskRepository) => repo.create({ id: "t1", name: "A", completed: false, project: "p-other" } as any),
      ],
      ["put", (repo: TaskRepository) => repo.put({ id: "t1", name: "A", completed: false, tags: ["g-other"] } as any)],
      ["replaceLinks", (repo: TaskRepository) => repo.replaceLinks({ taskId: "t1", links: { tags: ["g-other"] } })],
      ["setAssignee", (repo: TaskRepository) => repo.setAssignee({ taskId: "t1", assigneeId: "u-other" })],
    ])("%s refuses a linked id of another company with 400 and writes nothing", async (_name, call) => {
      const { repo } = build([project, source, tags]);
      neo4j.validateRelatedNodes.mockRejectedValue(new BadRequestException("Related node not found"));
      await expect(call(repo)).rejects.toBeInstanceOf(BadRequestException);
      expect(neo4j.writeOne).not.toHaveBeenCalled();
    });
  });

  describe("record links", () => {
    const useRule = () => security.recordAccess.mockImplementation(() => "RULE");

    it('filters a "record" list column by the read rule', async () => {
      useRule();
      const { repo } = build([order, tags]);
      await repo.findTask({ taskId: "t1" });
      const cypher = collapse((neo4j.readOne.mock.calls.at(-1)![0] as any).query);
      expect(cypher).toContain("[(task)-[:RELATES_TO]->(task_order:Order) WHERE RULE | task_order] AS task_order");
      expect(cypher).toContain("[(task)-[:TAGGED]->(task_tags:Tag) | task_tags] AS task_tags");
      expect(security.recordAccess).toHaveBeenCalledWith({
        label: "Order",
        alias: "task_order",
        action: "read",
        related: true,
      });
    });

    it("inserts the rule as text, whatever characters it holds", () => {
      security.recordAccess.mockImplementation(({ alias }) => `${alias}.a = $currentUserId OR ${alias}.b = '$&'`);
      const { repo } = build([order]);
      expect((repo as any).buildReturnStatement()).toContain(
        "[(task)-[:RELATES_TO]->(task_order:Order) WHERE task_order.a = $currentUserId OR task_order.b = '$&' | task_order] AS task_order",
      );
    });

    it("adds task_hiddenLinks only when a record link is configured", () => {
      useRule();
      const statement = (relationships: TodosRelationshipConfig[]) =>
        collapse((build(relationships).repo as any).buildReturnStatement());
      expect(statement([project, tags])).not.toContain("hiddenLinks");
      // A link that only grants access never counts as hidden.
      expect(statement([timeEntry])).not.toContain("hiddenLinks");
      const cypher = statement([tags, order, timeEntry]);
      expect(cypher).toMatch(
        /, \(EXISTS \{ MATCH \(task\)-\[:RELATES_TO\]->\(hidden_0:Order\) WHERE NOT \(RULE\) \}\) AS task_hiddenLinks$/,
      );
      expect(cypher).not.toContain("FOR_TASK");
    });

    it("joins the hidden checks of several record links with OR", () => {
      useRule();
      const quote = { ...order, key: "tag", model: tagMeta, direction: "in" as const };
      expect(collapse((build([order, quote]).repo as any).buildReturnStatement())).toContain(
        "(EXISTS { MATCH (task)-[:RELATES_TO]->(hidden_0:Order) WHERE NOT (RULE) } OR EXISTS { MATCH (task)<-[:RELATES_TO]-(hidden_1:Tag) WHERE NOT (RULE) }) AS task_hiddenLinks",
      );
    });

    it("reads the stored task without any read rule", async () => {
      let system = false;
      security.runAsSystem.mockImplementation(async (fn) => {
        system = true;
        try {
          return await fn();
        } finally {
          system = false;
        }
      });
      security.recordAccess.mockImplementation(() => (system ? "true" : "RULE"));
      neo4j.readOne.mockImplementation(async () => (system ? ({ id: "t1" } as any) : null));
      const { repo } = build([order]);
      await expect(repo.findStoredTask({ taskId: "t1" })).resolves.toEqual({ id: "t1" });
      expect(security.runAsSystem).toHaveBeenCalledTimes(1);
      expect(security.userHasAccess).not.toHaveBeenCalled();
      const call = neo4j.readOne.mock.calls.at(-1)![0] as any;
      expect(call.query).not.toContain("RULE");
      expect(call.query).not.toContain("(currentUser)");
      expect(call.query).toContain("$companyId IS NULL");
      expect(call.queryParams.searchValue).toBe("t1");
    });

    it("finds the readable ids of a link inside the company", async () => {
      useRule();
      // Another view of the label, registered first: the owner still answers.
      defineEntity<Entity & { name: string }>()({
        ...orderMeta,
        type: "order-views",
        isCompanyScoped: false,
        isProjection: true,
        fields: { name: { type: "string" } },
        relationships: {},
      });
      const orderDescriptor = defineEntity<Entity & { name: string }>()({
        ...orderMeta,
        fields: { name: { type: "string" } },
        relationships: {},
      });
      neo4j.readScalars.mockImplementation(async ({ map }: any) => [map({ id: "o1" })]);
      const { repo } = build([order]);
      await expect(repo.findReadableLinkedIds({ key: "order", ids: ["o1", "o2"] })).resolves.toEqual(["o1"]);
      expect(neo4j.initQuery).toHaveBeenLastCalledWith({ serialiser: orderDescriptor.model });
      const call = neo4j.readScalars.mock.calls.at(-1)![0];
      const cypher = collapse(call.query);
      expect(cypher).toContain("MATCH (n:Order) WHERE ($companyId IS NULL OR EXISTS {");
      expect(cypher).toContain("AND RULE WITH n, company, currentUser WHERE n.id IN $ids RETURN n.id AS id");
      expect(call.queryParams).toMatchObject({ companyId: "c1", ids: ["o1", "o2"] });
      expect(security.recordAccess).toHaveBeenLastCalledWith({
        label: "Order",
        alias: "n",
        action: "read",
        related: true,
      });
    });

    it("refuses to read a record link whose list column has no place for the rule", () => {
      const { repo } = build([order]);
      const base = Object.getPrototypeOf(TaskRepository.prototype);
      vi.spyOn(base, "buildListColumns").mockReturnValue(["[(task)-[:RELATES_TO]->(o:Order)|o] AS task_order"]);
      expect(() => (repo as any).buildReturnStatement()).toThrow(/cannot apply the read rule to "order"/);
      vi.restoreAllMocks();
    });

    it("returns the ids unchanged for a link without a record rule, and refuses an unknown one", async () => {
      const { repo } = build([tags, order, timeEntry]);
      await expect(repo.findReadableLinkedIds({ key: "tags", ids: ["g1"] })).resolves.toEqual(["g1"]);
      await expect(repo.findReadableLinkedIds({ key: "nope", ids: ["x"] })).rejects.toThrow(/unknown/);
      await expect(repo.findReadableLinkedIds({ key: "timeEntry", ids: ["x"] })).rejects.toThrow(/unknown/);
      // No descriptor registered for the label: nothing can answer, so nothing is assumed readable.
      await expect(repo.findReadableLinkedIds({ key: "order", ids: ["o1"] })).rejects.toThrow(/Order/);
      expect(neo4j.readScalars).not.toHaveBeenCalled();
    });

    it("isVisible also asks for Read on Task itself", async () => {
      security.recordAccess.mockImplementation(({ related }) => (related ? "RELATED" : "OWN"));
      neo4j.readScalars.mockImplementationOnce(async ({ map }: any) => [map({ id: "t1" })]);
      const { repo } = build([order]);
      await expect(repo.isVisible({ taskId: "t1" })).resolves.toBe(true);
      await expect(repo.isVisible({ taskId: "t2" })).resolves.toBe(false);
      expect(security.recordAccess).toHaveBeenCalledWith({
        label: "Task",
        alias: "task",
        action: "read",
        related: true,
      });
      const call = neo4j.readScalars.mock.calls[0][0];
      const cypher = collapse(call.query);
      expect(cypher).toContain("WHERE EXISTS { MATCH (task)-[:CREATED_BY]->(currentUser) }");
      expect(cypher).toMatch(/WITH task, company, currentUser WHERE RELATED RETURN task\.id AS id$/);
      expect(call.queryParams.searchValue).toBe("t1");
    });

    it("does not hand record links to the library's own link check", () => {
      const { repo } = build([order, tags]);
      const params = { id: "t1", assignee: "u2", order: ["o1"], tags: ["g1"] };
      const labels = (mode: string, relationship?: string) =>
        (repo as any).relatedIdsFor(params, mode, relationship).map((entry: { label: string }) => entry.label);
      for (const mode of ["create", "put", "patch"]) {
        expect(labels(mode)).toEqual(["User", "Tag"]);
      }
      expect(labels("add", "order")).toEqual(["Order"]);
      expect(params.order).toEqual(["o1"]);
    });

    it("treats a link that only grants access as no link", async () => {
      const { repo } = build([order, timeEntry]);
      vi.spyOn(repo, "patch").mockResolvedValue(undefined);
      await expect(repo.replaceLinks({ taskId: "t1", links: { timeEntry: ["e1"] } })).rejects.toThrow(/grantOnly/);
      await expect(repo.findByLinked({ key: "timeEntry", relatedId: "e1" })).rejects.toBeInstanceOf(
        BadRequestException,
      );
      await repo.findFiltered({});
      expect(collapse(lastRead())).toContain("(task)<-[:FOR_TASK]-(task_access_1:TimeEntry)");
    });
  });
});
