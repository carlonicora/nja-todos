import "reflect-metadata";
import { BadRequestException } from "@nestjs/common";
import {
  entityDescriptorRegistry,
  entityTenancyRegistry,
  type Neo4jService,
  type SecurityService,
} from "@carlonicora/nestjs-neo4jsonapi";
import type { ClsService } from "nestjs-cls";
import { afterEach, beforeEach, describe, expect, it, vi, type Mocked } from "vitest";
import type { TodosModuleConfig } from "../../config/todos.config";
import { buildTaskCommentDescriptor } from "../entities/taskcomment";
import { TaskCommentRepository } from "./taskcomment.repository";

describe("TaskCommentRepository", () => {
  let neo4j: Mocked<Pick<Neo4jService, "initQuery" | "readOne" | "readMany" | "writeOne" | "validateRelatedNodes">> & {
    bindsRequestContext: true;
  };
  let cls: Mocked<Pick<ClsService, "get">>;
  let security: Mocked<Pick<SecurityService, "userHasAccess" | "recordAccess" | "recordAccessApplies">>;
  let repo: TaskCommentRepository;
  let descriptor: ReturnType<typeof buildTaskCommentDescriptor>;

  beforeEach(() => {
    neo4j = {
      bindsRequestContext: true,
      initQuery: vi.fn(() => ({ query: "", queryParams: { companyId: "c1", currentUserId: "u1" } }) as any),
      readOne: vi.fn() as any,
      readMany: vi.fn().mockResolvedValue([]),
      writeOne: vi.fn() as any,
      validateRelatedNodes: vi.fn().mockResolvedValue(undefined),
    };
    const values: Record<string, unknown> = { companyId: "c1", userId: "u1" };
    cls = { get: vi.fn((key: string) => values[key]) as any };
    security = {
      userHasAccess: vi.fn(({ validator }) => validator()),
      recordAccess: vi.fn(({ label }) => `/*rbac:${label}*/ true`),
      recordAccessApplies: vi.fn(() => false),
    };
    const config: TodosModuleConfig = { relationships: [], taskPath: () => "/x" };
    descriptor = buildTaskCommentDescriptor(config);
    repo = new TaskCommentRepository(neo4j as any, security as any, cls as any, descriptor);
  });

  afterEach(() => {
    entityTenancyRegistry.unregister("TaskComment");
    entityDescriptorRegistry.unregister("taskcomments");
  });

  it("findByTask lists a task's comments oldest first", async () => {
    await repo.findByTask({ taskId: "t1", fetchAll: true });
    expect(neo4j.initQuery).toHaveBeenCalledWith({ serialiser: descriptor.model, cursor: undefined, fetchAll: true });
    const call = neo4j.readMany.mock.calls[0][0] as any;
    expect(call.query).toContain("$companyId IS NULL");
    expect(call.query).toContain("MATCH (:Task {id: $taskId})-[:HAS_COMMENT]->(taskcomment)");
    expect(call.query).toContain("taskcomment.createdAt ASC");
    expect(call.query).toContain("{CURSOR}");
    expect(call.queryParams.taskId).toBe("t1");
  });

  it("findComment reads by id", async () => {
    neo4j.readOne.mockResolvedValue({ id: "c1" } as any);
    await expect(repo.findComment({ id: "c1" })).resolves.toEqual({ id: "c1" });
    expect((neo4j.readOne.mock.calls[0][0] as any).queryParams.searchValue).toBe("c1");
  });

  it("findAuthorId returns the owner id, or undefined", async () => {
    neo4j.readOne.mockResolvedValueOnce({ id: "c1", owner: { id: "u9" } } as any);
    await expect(repo.findAuthorId({ id: "c1" })).resolves.toBe("u9");
    neo4j.readOne.mockResolvedValueOnce(null as any);
    await expect(repo.findAuthorId({ id: "c1" })).resolves.toBeUndefined();
    neo4j.readOne.mockResolvedValueOnce({ id: "c1" } as any);
    await expect(repo.findAuthorId({ id: "c1" })).resolves.toBeUndefined();
  });

  it("adding a comment to a task of another company is refused with 400 and writes nothing", async () => {
    neo4j.validateRelatedNodes.mockRejectedValue(new BadRequestException("Related node not found"));
    await expect(repo.create({ id: "k1", content: "[]", owner: "u1", task: "t-other" } as any)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(neo4j.writeOne).not.toHaveBeenCalled();
  });
});
