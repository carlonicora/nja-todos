import "reflect-metadata";
import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from "@nestjs/common";
import {
  entityDescriptorRegistry,
  entityTenancyRegistry,
  type JsonApiService,
  type RbacPermissionService,
} from "@carlonicora/nestjs-neo4jsonapi";
import type { EventEmitter2 } from "@nestjs/event-emitter";
import type { Queue } from "bullmq";
import type { ClsService } from "nestjs-cls";
import { afterEach, beforeEach, describe, expect, it, vi, type Mocked } from "vitest";
import { TodosEvent } from "../../../shared/todos.events";
import { TODOS_MODULE_IDS } from "../../../shared/todos.module.ids";
import type { TodosModuleConfig } from "../../config/todos.config";
import type { TaskRepository } from "../../task/repositories/task.repository";
import { buildTaskCommentDescriptor } from "../entities/taskcomment";
import type { TaskCommentRepository } from "../repositories/taskcomment.repository";
import { TaskCommentService } from "./taskcomment.service";

describe("TaskCommentService", () => {
  let descriptor: ReturnType<typeof buildTaskCommentDescriptor>;
  let repo: Mocked<Pick<TaskCommentRepository, "findByTask" | "findComment" | "create" | "patch" | "delete">>;
  let taskRepo: Mocked<Pick<TaskRepository, "findTask">>;
  let jsonApi: Mocked<Pick<JsonApiService, "buildSingle" | "buildList">>;
  let queue: Mocked<Pick<Queue, "add">>;
  let emitter: Mocked<Pick<EventEmitter2, "emit">>;
  let cls: Mocked<Pick<ClsService, "get">>;
  let rbac: Mocked<Pick<RbacPermissionService, "can">>;
  let service: TaskCommentService;
  let comment: any;

  const postData = () =>
    ({
      type: "taskcomments",
      id: "k1",
      attributes: { content: "[]" },
      relationships: { task: { data: { type: "tasks", id: "t1" } } },
    }) as any;
  const putData = () =>
    ({
      type: "taskcomments",
      id: "k1",
      attributes: { content: "[1]" },
      relationships: { task: { data: { type: "tasks", id: "t1" } } },
    }) as any;

  beforeEach(() => {
    const config: TodosModuleConfig = { relationships: [], taskPath: () => "/x" };
    descriptor = buildTaskCommentDescriptor(config);
    comment = { id: "k1", content: "[]", owner: { id: "actor" }, task: { id: "t1" } };
    repo = {
      findByTask: vi.fn().mockResolvedValue([]),
      findComment: vi.fn().mockResolvedValue(comment),
      create: vi.fn().mockResolvedValue(undefined),
      patch: vi.fn().mockResolvedValue(undefined),
      delete: vi.fn().mockResolvedValue(undefined),
    };
    taskRepo = { findTask: vi.fn().mockResolvedValue({ id: "t1" }) };
    jsonApi = {
      buildSingle: vi.fn().mockReturnValue({ doc: true }),
      buildList: vi.fn().mockReturnValue({ doc: true }),
    };
    queue = { add: vi.fn().mockResolvedValue(undefined) as any };
    emitter = { emit: vi.fn() };
    const values: Record<string, unknown> = { userId: "actor", companyId: "c1" };
    cls = { get: vi.fn((key: string) => values[key]) as any };
    rbac = { can: vi.fn().mockResolvedValue(true) };
    service = new TaskCommentService(
      jsonApi as any,
      repo as any,
      taskRepo as any,
      queue as any,
      cls as any,
      emitter as any,
      descriptor,
      rbac as any,
    );
  });

  afterEach(() => {
    entityTenancyRegistry.unregister("TaskComment");
    entityDescriptorRegistry.unregister("taskcomments");
  });

  describe("createFromDTO", () => {
    it("creates with the actor as author, notifies and announces", async () => {
      await service.createFromDTO({ data: postData() });
      expect(repo.create).toHaveBeenCalledWith({ id: "k1", content: "[]", owner: "actor", task: "t1" });
      expect(queue.add).toHaveBeenCalledWith(
        "task_commented_on",
        { taskId: "t1", actorId: "actor", companyId: "c1", commentId: "k1" },
        { jobId: expect.stringMatching(/^task_commented_on-/) },
      );
      expect(emitter.emit).toHaveBeenCalledWith(TodosEvent.CommentCreated, {
        comment,
        taskId: "t1",
        actorId: "actor",
        companyId: "c1",
        changes: [],
      });
      expect(jsonApi.buildSingle).toHaveBeenCalledWith(descriptor.model, comment);
    });

    it("copies the request language into the notification job", async () => {
      const values: Record<string, unknown> = { userId: "actor", companyId: "c1", language: "it" };
      cls.get.mockImplementation(((key: string) => values[key]) as any);
      await service.createFromDTO({ data: postData() });
      expect(queue.add).toHaveBeenCalledWith(
        "task_commented_on",
        { taskId: "t1", actorId: "actor", companyId: "c1", commentId: "k1", language: "it" },
        { jobId: expect.stringMatching(/^task_commented_on-/) },
      );
    });

    it("answers 409 on an existing id", async () => {
      repo.create.mockRejectedValueOnce({ code: "Neo.ClientError.Schema.ConstraintValidationFailed" });
      await expect(service.createFromDTO({ data: postData() })).rejects.toBeInstanceOf(ConflictException);
      expect(queue.add).not.toHaveBeenCalled();
      expect(emitter.emit).not.toHaveBeenCalled();
    });
  });

  describe("putFromDTO", () => {
    it("the author changes the content; the event carries the comment before, after and what changed", async () => {
      const after = { ...comment, content: "[1]" };
      repo.findComment.mockResolvedValueOnce(comment).mockResolvedValue(after);
      await service.putFromDTO({ data: putData() });
      expect(repo.patch).toHaveBeenCalledWith({ id: "k1", content: "[1]" });
      expect(emitter.emit).toHaveBeenCalledWith(TodosEvent.CommentUpdated, {
        comment: after,
        previous: comment,
        taskId: "t1",
        actorId: "actor",
        companyId: "c1",
        changes: ["content"],
      });
    });

    it("the same text sent again lists no change", async () => {
      await service.putFromDTO({ data: { ...putData(), attributes: { content: "[]" } } });
      expect(emitter.emit.mock.calls[0][1]).toMatchObject({ previous: comment, changes: [] });
    });

    it("patchFromDTO is the same author-only edit", async () => {
      repo.findComment.mockResolvedValueOnce({ ...comment, owner: { id: "someone" } });
      await expect(service.patchFromDTO({ data: putData() })).rejects.toBeInstanceOf(ForbiddenException);
      expect(repo.patch).not.toHaveBeenCalled();
      await service.patchFromDTO({ data: putData() });
      expect(repo.patch).toHaveBeenCalledWith({ id: "k1", content: "[1]" });
    });

    it("another user, or a comment with no author, is refused with 403", async () => {
      repo.findComment.mockResolvedValueOnce({ ...comment, owner: { id: "someone" } });
      await expect(service.putFromDTO({ data: putData() })).rejects.toBeInstanceOf(ForbiddenException);
      repo.findComment.mockResolvedValueOnce({ ...comment, owner: undefined });
      await expect(service.putFromDTO({ data: putData() })).rejects.toBeInstanceOf(ForbiddenException);
      expect(repo.patch).not.toHaveBeenCalled();
    });

    it("a different task answers 400 and writes nothing (the link is immutable)", async () => {
      const moved = { ...putData(), relationships: { task: { data: { type: "tasks", id: "t2" } } } };
      await expect(service.putFromDTO({ data: moved })).rejects.toBeInstanceOf(BadRequestException);
      expect(repo.patch).not.toHaveBeenCalled();
      expect(emitter.emit).not.toHaveBeenCalled();
    });

    it("a missing comment answers 404", async () => {
      repo.findComment.mockResolvedValueOnce(null);
      await expect(service.putFromDTO({ data: putData() })).rejects.toBeInstanceOf(NotFoundException);
      expect(repo.patch).not.toHaveBeenCalled();
    });
  });

  describe("delete", () => {
    it("the author deletes and the comment read before is announced", async () => {
      await service.delete({ id: "k1" });
      expect(repo.delete).toHaveBeenCalledWith({ id: "k1" });
      expect(emitter.emit).toHaveBeenCalledWith(TodosEvent.CommentDeleted, {
        comment,
        taskId: "t1",
        actorId: "actor",
        companyId: "c1",
        changes: [],
      });
    });

    it("another user is refused with 403, a missing comment with 404", async () => {
      repo.findComment.mockResolvedValueOnce({ ...comment, owner: { id: "someone" } });
      await expect(service.delete({ id: "k1" })).rejects.toBeInstanceOf(ForbiddenException);
      repo.findComment.mockResolvedValueOnce({ ...comment, owner: undefined });
      await expect(service.delete({ id: "k1" })).rejects.toBeInstanceOf(ForbiddenException);
      repo.findComment.mockResolvedValueOnce(null);
      await expect(service.delete({ id: "k1" })).rejects.toBeInstanceOf(NotFoundException);
      expect(repo.delete).not.toHaveBeenCalled();
    });
  });

  it("findTaskElement names the comment's task, or nothing once the comment is gone", async () => {
    expect(await service.findTaskElement({ commentId: "k1" })).toEqual([{ type: "tasks", id: "t1" }]);
    expect(repo.findComment).toHaveBeenCalledWith({ id: "k1" });
    repo.findComment.mockResolvedValueOnce(null);
    expect(await service.findTaskElement({ commentId: "k1" })).toEqual([]);
  });

  it("findByTask builds the list", async () => {
    const rows = [comment];
    repo.findByTask.mockResolvedValue(rows);
    await service.findByTask({ taskId: "t1", query: {}, fetchAll: true });
    expect(repo.findByTask).toHaveBeenCalledWith(expect.objectContaining({ taskId: "t1", fetchAll: true }));
    expect(jsonApi.buildList).toHaveBeenCalledWith(descriptor.model, rows, expect.anything());
  });

  it.each([
    ["findByTask", (s: TaskCommentService) => s.findByTask({ taskId: "t1", query: {} })],
    [
      "createFromDTO",
      (s: TaskCommentService) =>
        s.createFromDTO({
          data: {
            type: "taskcomments",
            id: "k1",
            attributes: { content: "[]" },
            relationships: { task: { data: { type: "tasks", id: "t1" } } },
          } as any,
        }),
    ],
    [
      "putFromDTO",
      (s: TaskCommentService) =>
        s.putFromDTO({ data: { type: "taskcomments", id: "k1", attributes: { content: "[]" } } as any }),
    ],
    [
      "patchFromDTO",
      (s: TaskCommentService) =>
        s.patchFromDTO({ data: { type: "taskcomments", id: "k1", attributes: { content: "[]" } } as any }),
    ],
    ["findById", (s: TaskCommentService) => s.findById({ id: "k1" })],
    ["findByRelated", (s: TaskCommentService) => s.findByRelated({ relationship: "task", id: "t1", query: {} })],
    ["delete", (s: TaskCommentService) => s.delete({ id: "k1" })],
  ])("%s on a task the user cannot see answers 404 and writes nothing", async (_name, call) => {
    taskRepo.findTask.mockResolvedValue(null);
    await expect(call(service)).rejects.toBeInstanceOf(NotFoundException);
    expect(repo.create).not.toHaveBeenCalled();
    expect(repo.patch).not.toHaveBeenCalled();
    expect(repo.delete).not.toHaveBeenCalled();
    expect(repo.findByTask).not.toHaveBeenCalled();
    expect(queue.add).not.toHaveBeenCalled();
  });

  describe("Read on Task", () => {
    const calls: Record<string, () => Promise<unknown>> = {
      list: () => service.findByTask({ taskId: "t1", query: {} }),
      create: () => service.createFromDTO({ data: postData() }),
      update: () => service.putFromDTO({ data: putData() }),
      patch: () => service.patchFromDTO({ data: putData() }),
      delete: () => service.delete({ id: "k1" }),
      findById: () => service.findById({ id: "k1" }),
    };

    it.each(["list", "create", "update", "patch", "delete", "findById"])(
      "%s: forbidden without Read on Task",
      async (name) => {
        rbac.can.mockResolvedValue(false);
        await expect(calls[name]()).rejects.toBeInstanceOf(ForbiddenException);
        expect(rbac.can).toHaveBeenCalledWith({ userId: "actor", moduleId: TODOS_MODULE_IDS.Task, action: "read" });
        expect(repo.findComment).not.toHaveBeenCalled();
        expect(taskRepo.findTask).not.toHaveBeenCalled();
      },
    );

    it("answers not found for a task the user is not admitted to", async () => {
      taskRepo.findTask.mockResolvedValue(null);
      await expect(service.findByTask({ taskId: "t1", query: {} })).rejects.toBeInstanceOf(NotFoundException);
      expect(rbac.can).toHaveBeenCalled();
      expect(repo.findByTask).not.toHaveBeenCalled();
    });

    it.each([
      ["an automated job", { userId: "actor", companyId: "c1", isAutomatedJob: true }],
      ["a call without a user", { companyId: "c1" }],
    ])("does not ask for %s", async (_name, values: Record<string, unknown>) => {
      cls.get.mockImplementation(((key: string) => values[key]) as any);
      await service.findByTask({ taskId: "t1", query: {} });
      expect(rbac.can).not.toHaveBeenCalled();
    });
  });

  describe("inherited reads obey the task read rule", () => {
    it("findById returns a comment of a visible task", async () => {
      await expect(service.findById({ id: "k1" })).resolves.toEqual({ doc: true });
      expect(taskRepo.findTask).toHaveBeenCalledWith({ taskId: "t1" });
      expect(jsonApi.buildSingle).toHaveBeenCalledWith(descriptor.model, comment);
    });

    it("findByRelated lists through findByTask", async () => {
      await service.findByRelated({ relationship: "task", id: "t1", query: {} });
      expect(repo.findByTask).toHaveBeenCalledWith(expect.objectContaining({ taskId: "t1" }));
    });

    it("find and any other relationship are refused", async () => {
      await expect(service.find()).rejects.toBeInstanceOf(BadRequestException);
      await expect(service.findByRelated({ relationship: "owner", id: "u1", query: {} })).rejects.toBeInstanceOf(
        BadRequestException,
      );
      expect(repo.findByTask).not.toHaveBeenCalled();
    });
  });

  it("a comment with no task answers 404", async () => {
    repo.findComment.mockResolvedValueOnce({ ...comment, task: undefined });
    await expect(service.putFromDTO({ data: putData() })).rejects.toBeInstanceOf(NotFoundException);
    expect(repo.patch).not.toHaveBeenCalled();
  });
});
