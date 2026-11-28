import "reflect-metadata";
import { BadRequestException, ConflictException, NotFoundException } from "@nestjs/common";
import { entityDescriptorRegistry, entityTenancyRegistry, type JsonApiService } from "@carlonicora/nestjs-neo4jsonapi";
import type { EventEmitter2 } from "@nestjs/event-emitter";
import type { Queue } from "bullmq";
import type { ClsService } from "nestjs-cls";
import { afterEach, beforeEach, describe, expect, it, vi, type Mocked } from "vitest";
import { TodosEvent } from "../../../shared/todos.events";
import type { TodosModuleConfig } from "../../config/todos.config";
import { buildTaskDescriptor } from "../entities/task";
import type { TaskRepository } from "../repositories/task.repository";
import { TaskService } from "./task.service";

const projectMeta = { type: "projects", endpoint: "projects", nodeName: "project", labelName: "Project" };
const tagMeta = { type: "tags", endpoint: "tags", nodeName: "tag", labelName: "Tag" };
const sourceMeta = { type: "sources", endpoint: "sources", nodeName: "source", labelName: "Source" };

const config: TodosModuleConfig = {
  taskPath: () => "/x",
  relationships: [
    {
      key: "project",
      model: projectMeta,
      relationship: "PART_OF",
      direction: "out",
      cardinality: "one",
      required: true,
      immutable: true,
    },
    { key: "tags", model: tagMeta, relationship: "TAGGED", direction: "out", cardinality: "many" },
    {
      key: "source",
      model: sourceMeta,
      relationship: "DERIVED_FROM",
      direction: "out",
      cardinality: "one",
      readOnly: true,
    },
  ],
};

type RepoMock = Mocked<
  Pick<
    TaskRepository,
    | "findTask"
    | "findFiltered"
    | "findByLinked"
    | "findByUser"
    | "create"
    | "put"
    | "patch"
    | "replaceLinks"
    | "setAssignee"
    | "clearAssignee"
    | "setCompleted"
    | "deleteWithComments"
    | "setReadOnlyLink"
  >
>;

const jobId = (name: string) => ({ jobId: expect.stringMatching(new RegExp(`^${name}-[0-9a-f-]{36}$`)) });

describe("TaskService", () => {
  let descriptor: ReturnType<typeof buildTaskDescriptor>;
  let repo: RepoMock;
  let jsonApi: Mocked<Pick<JsonApiService, "buildSingle" | "buildList">>;
  let queue: Mocked<Pick<Queue, "add">>;
  let emitter: Mocked<Pick<EventEmitter2, "emit">>;
  let cls: Mocked<Pick<ClsService, "get">>;
  let service: TaskService;
  let before: any;

  const events = (name: string) => emitter.emit.mock.calls.filter(([event]) => event === name);

  /** findTask answers `before` first, then `after`. */
  const thenAfter = (after: any) => {
    repo.findTask.mockReset();
    repo.findTask.mockResolvedValueOnce(before).mockResolvedValue(after);
  };

  beforeEach(() => {
    descriptor = buildTaskDescriptor(config);
    before = {
      id: "t1",
      name: "A",
      completed: false,
      priority: "low",
      dueDate: undefined,
      owner: { id: "owner" },
      assignee: { id: "a1" },
      project: { id: "p1" },
      tags: [{ id: "g1" }],
    };
    repo = {
      findTask: vi.fn().mockResolvedValue(before),
      findFiltered: vi.fn().mockResolvedValue([]),
      findByLinked: vi.fn().mockResolvedValue([]),
      findByUser: vi.fn().mockResolvedValue([]),
      create: vi.fn().mockResolvedValue(undefined),
      put: vi.fn().mockResolvedValue(undefined),
      patch: vi.fn().mockResolvedValue(undefined),
      replaceLinks: vi.fn().mockResolvedValue(undefined),
      setAssignee: vi.fn().mockResolvedValue(undefined),
      clearAssignee: vi.fn().mockResolvedValue(undefined),
      setCompleted: vi.fn().mockResolvedValue(true),
      deleteWithComments: vi.fn().mockResolvedValue(undefined),
      setReadOnlyLink: vi.fn().mockResolvedValue(undefined),
    };
    jsonApi = {
      buildSingle: vi.fn().mockReturnValue({ doc: true }),
      buildList: vi.fn().mockReturnValue({ doc: true }),
    };
    queue = { add: vi.fn().mockResolvedValue(undefined) as any };
    emitter = { emit: vi.fn() };
    const values: Record<string, unknown> = { userId: "actor", companyId: "c1" };
    cls = { get: vi.fn((key: string) => values[key]) as any };
    service = new TaskService(
      jsonApi as any,
      repo as any,
      queue as any,
      cls as any,
      emitter as any,
      descriptor,
      config,
    );
  });

  afterEach(() => {
    for (const label of ["Task", "Project", "Tag", "Source"]) entityTenancyRegistry.unregister(label);
    entityDescriptorRegistry.unregister("tasks");
  });

  const postData = (relationships: Record<string, any> = {}) => ({
    type: "tasks",
    id: "t1",
    attributes: { name: "A" },
    relationships: { project: { data: { type: "projects", id: "p1" } }, ...relationships },
  });

  describe("createFromDTO", () => {
    it("creates with the actor as owner and announces it", async () => {
      const after = { ...before, assignee: undefined };
      repo.findTask.mockResolvedValue(after);
      await service.createFromDTO({ data: postData() as any });
      expect(repo.create).toHaveBeenCalledWith(
        expect.objectContaining({ owner: "actor", project: "p1", completed: false }),
      );
      expect(emitter.emit).toHaveBeenCalledWith(TodosEvent.TaskCreated, {
        task: after,
        actorId: "actor",
        companyId: "c1",
        changes: [],
      });
      expect(queue.add).not.toHaveBeenCalled();
      expect(jsonApi.buildSingle).toHaveBeenCalledWith(descriptor.model, after);
    });

    it("notifies a new assignee who is not the actor", async () => {
      await service.createFromDTO({ data: postData({ assignee: { data: { type: "users", id: "a2" } } }) as any });
      expect(queue.add).toHaveBeenCalledWith(
        "task_assigned",
        { taskId: "t1", actorId: "actor", companyId: "c1", recipientId: "a2" },
        jobId("task_assigned"),
      );
    });

    it("announces the assignee set on create, with no previous task and one job", async () => {
      const after = { ...before, assignee: { id: "a2" } };
      repo.findTask.mockResolvedValue(after);
      await service.createFromDTO({ data: postData({ assignee: { data: { type: "users", id: "a2" } } }) as any });
      expect(events(TodosEvent.TaskAssigneeChanged)).toEqual([
        [TodosEvent.TaskAssigneeChanged, { task: after, actorId: "actor", companyId: "c1", changes: ["assignee"] }],
      ]);
      expect(queue.add).toHaveBeenCalledTimes(1);
    });

    it("announces no assignee change for a task created without one", async () => {
      repo.findTask.mockResolvedValue({ ...before, assignee: undefined });
      await service.createFromDTO({ data: postData() as any });
      expect(events(TodosEvent.TaskAssigneeChanged)).toHaveLength(0);
    });

    it("does not notify the actor assigning themselves", async () => {
      await service.createFromDTO({ data: postData({ assignee: { data: { type: "users", id: "actor" } } }) as any });
      expect(queue.add).not.toHaveBeenCalled();
    });

    it("answers 409 on an existing id and rethrows anything else", async () => {
      repo.create.mockRejectedValueOnce({ code: "Neo.ClientError.Schema.ConstraintValidationFailed" });
      await expect(service.createFromDTO({ data: postData() as any })).rejects.toBeInstanceOf(ConflictException);
      const other = new Error("boom");
      repo.create.mockRejectedValueOnce(other);
      await expect(service.createFromDTO({ data: postData() as any })).rejects.toBe(other);
      expect(emitter.emit).not.toHaveBeenCalled();
      expect(queue.add).not.toHaveBeenCalled();
    });
  });

  describe("patchFromDTO", () => {
    const patchData = (attributes: Record<string, any>) => ({ type: "tasks", id: "t1", attributes }) as any;

    it("writes only the attributes sent and announces the change", async () => {
      const after = { ...before, name: "B" };
      thenAfter(after);
      await service.patchFromDTO({ data: patchData({ name: "B" }) });
      expect(repo.patch).toHaveBeenCalledWith({ id: "t1", name: "B" });
      expect(emitter.emit).toHaveBeenCalledTimes(1);
      expect(emitter.emit).toHaveBeenCalledWith(TodosEvent.TaskUpdated, {
        task: after,
        previous: before,
        actorId: "actor",
        companyId: "c1",
        changes: ["name"],
      });
      expect(queue.add).not.toHaveBeenCalled();
    });

    it("passes nulls through and lists the fields that differ", async () => {
      thenAfter({ ...before, priority: undefined, dueDate: undefined });
      await service.patchFromDTO({ data: patchData({ priority: null, dueDate: null }) });
      expect(repo.patch).toHaveBeenCalledWith({ id: "t1", priority: null, dueDate: null });
      expect(events(TodosEvent.TaskUpdated)[0][1]).toMatchObject({ changes: ["priority"] });
    });

    it("completing an open task announces it and notifies", async () => {
      thenAfter({ ...before, completed: true });
      await service.patchFromDTO({ data: patchData({ completed: true }) });
      // the completion goes through the guarded transition, never the generic patch
      expect(repo.setCompleted).toHaveBeenCalledWith({ taskId: "t1", completed: true });
      expect(repo.patch).not.toHaveBeenCalled();
      expect(events(TodosEvent.TaskCompleted)).toHaveLength(1);
      expect(queue.add).toHaveBeenCalledWith(
        "task_completed",
        { taskId: "t1", actorId: "actor", companyId: "c1" },
        jobId("task_completed"),
      );
    });

    it("reopening a completed task announces it without a job", async () => {
      before = { ...before, completed: true };
      thenAfter({ ...before, completed: false });
      await service.patchFromDTO({ data: patchData({ completed: false }) });
      expect(events(TodosEvent.TaskReopened)).toHaveLength(1);
      expect(queue.add).not.toHaveBeenCalled();
    });

    it("the stored value sent again announces nothing", async () => {
      thenAfter({ ...before });
      await service.patchFromDTO({ data: patchData({ completed: false }) });
      expect(repo.setCompleted).not.toHaveBeenCalled();
      expect(events(TodosEvent.TaskCompleted)).toHaveLength(0);
      expect(events(TodosEvent.TaskReopened)).toHaveLength(0);
      expect(queue.add).not.toHaveBeenCalled();
    });

    it("other attributes sent with completed are patched, completed goes through the transition", async () => {
      thenAfter({ ...before, name: "B", completed: true });
      await service.patchFromDTO({ data: patchData({ name: "B", completed: true }) });
      expect(repo.patch).toHaveBeenCalledWith({ id: "t1", name: "B" });
      expect(repo.setCompleted).toHaveBeenCalledWith({ taskId: "t1", completed: true });
      expect(events(TodosEvent.TaskUpdated)[0][1]).toMatchObject({ changes: ["name"] });
      expect(events(TodosEvent.TaskCompleted)).toHaveLength(1);
    });

    it("two simultaneous PATCH completed: true notify once", async () => {
      // Both read the task open; the lock lets only the first change it.
      repo.findTask.mockReset();
      repo.findTask
        .mockResolvedValueOnce(before)
        .mockResolvedValueOnce(before)
        .mockResolvedValue({
          ...before,
          completed: true,
        });
      repo.setCompleted.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
      await Promise.all([
        service.patchFromDTO({ data: patchData({ completed: true }) }),
        service.patchFromDTO({ data: patchData({ completed: true }) }),
      ]);
      expect(repo.setCompleted).toHaveBeenCalledTimes(2);
      expect(events(TodosEvent.TaskCompleted)).toHaveLength(1);
      expect(queue.add).toHaveBeenCalledTimes(1);
    });
  });

  describe("a task the user cannot see, or a missing one", () => {
    it.each([
      ["findTask", (s: TaskService) => s.findTask({ taskId: "t1" })],
      [
        "patchFromDTO",
        (s: TaskService) => s.patchFromDTO({ data: { type: "tasks", id: "t1", attributes: { name: "B" } } as any }),
      ],
      [
        "putFromDTO",
        (s: TaskService) => s.putFromDTO({ data: { type: "tasks", id: "t1", attributes: { name: "B" } } as any }),
      ],
      [
        "patchLinksFromDTO",
        (s: TaskService) =>
          s.patchLinksFromDTO({ data: { type: "tasks", id: "t1", relationships: { tags: { data: [] } } } as any }),
      ],
      ["setCompleted", (s: TaskService) => s.setCompleted({ taskId: "t1", completed: true })],
      ["setAssignee", (s: TaskService) => s.setAssignee({ taskId: "t1", assigneeId: "a2" })],
      ["clearAssignee", (s: TaskService) => s.clearAssignee({ taskId: "t1" })],
      ["deleteTask", (s: TaskService) => s.deleteTask({ taskId: "t1" })],
      ["findById (inherited name)", (s: TaskService) => s.findById({ id: "t1" })],
      ["delete (inherited name)", (s: TaskService) => s.delete({ id: "t1" })],
      ["setReadOnlyLink", (s: TaskService) => s.setReadOnlyLink({ taskId: "t1", key: "source", ids: ["s1"] })],
    ])("%s answers 404 and writes nothing", async (_name, call) => {
      repo.findTask.mockReset();
      repo.findTask.mockResolvedValue(null);
      await expect(call(service)).rejects.toBeInstanceOf(NotFoundException);
      for (const write of [
        repo.create,
        repo.put,
        repo.patch,
        repo.replaceLinks,
        repo.setAssignee,
        repo.clearAssignee,
        repo.setCompleted,
        repo.deleteWithComments,
        repo.setReadOnlyLink,
      ]) {
        expect(write).not.toHaveBeenCalled();
      }
      expect(emitter.emit).not.toHaveBeenCalled();
      expect(queue.add).not.toHaveBeenCalled();
    });
  });

  describe("putFromDTO", () => {
    const putData = (relationships: Record<string, any> = {}, attributes: Record<string, any> = { name: "A" }) =>
      ({ type: "tasks", id: "t1", attributes, relationships }) as any;

    it("never writes the owner or an immutable link sent with its stored value", async () => {
      await service.putFromDTO({ data: putData({ project: { data: { type: "projects", id: "p1" } } }) });
      const params = repo.put.mock.calls[0][0];
      expect(params).not.toHaveProperty("owner");
      expect(params).not.toHaveProperty("project");
      expect(params.assignee).toBeUndefined();
    });

    it("refuses a different immutable link and writes nothing", async () => {
      await expect(
        service.putFromDTO({ data: putData({ project: { data: { type: "projects", id: "p9" } } }) }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(repo.put).not.toHaveBeenCalled();
      expect(repo.setCompleted).not.toHaveBeenCalled();
      expect(emitter.emit).not.toHaveBeenCalled();
    });

    it("a new assignee is announced and notified", async () => {
      thenAfter({ ...before, assignee: { id: "a2" } });
      await service.putFromDTO({
        data: putData({
          assignee: { data: { type: "users", id: "a2" } },
          tags: { data: [{ type: "tags", id: "g1" }] },
        }),
      });
      expect(repo.put.mock.calls[0][0].assignee).toBe("a2");
      expect(events(TodosEvent.TaskAssigneeChanged)[0][1]).toMatchObject({ changes: ["assignee"] });
      expect(queue.add).toHaveBeenCalledWith(
        "task_assigned",
        { taskId: "t1", actorId: "actor", companyId: "c1", recipientId: "a2" },
        jobId("task_assigned"),
      );
    });

    it("changed links are announced", async () => {
      thenAfter({ ...before, tags: [] });
      await service.putFromDTO({ data: putData({ assignee: { data: { type: "users", id: "a1" } } }) });
      expect(events(TodosEvent.TaskLinksChanged)[0][1]).toMatchObject({ changes: ["tags"] });
    });

    it("a completed flip is announced and notified, through the guarded transition", async () => {
      thenAfter({ ...before, completed: true });
      await service.putFromDTO({ data: putData({}, { name: "A", completed: true }) });
      expect(repo.put.mock.calls[0][0].completed).toBe(false);
      expect(repo.setCompleted).toHaveBeenCalledWith({ taskId: "t1", completed: true });
      expect(events(TodosEvent.TaskCompleted)).toHaveLength(1);
      expect(queue.add).toHaveBeenCalledWith("task_completed", expect.anything(), jobId("task_completed"));
    });

    it("a completed flip a simultaneous request made first is not announced again", async () => {
      thenAfter({ ...before, completed: true });
      repo.setCompleted.mockResolvedValueOnce(false);
      await service.putFromDTO({ data: putData({}, { name: "A", completed: true }) });
      expect(events(TodosEvent.TaskCompleted)).toHaveLength(0);
      expect(queue.add).not.toHaveBeenCalled();
    });
  });

  describe("patchLinksFromDTO", () => {
    const linksData = (relationships: Record<string, any>) => ({ type: "tasks", id: "t1", relationships }) as any;

    it("replaces the writable links and keeps the immutable one", async () => {
      thenAfter({ ...before, tags: [] });
      await service.patchLinksFromDTO({
        data: linksData({ project: { data: { type: "projects", id: "p1" } }, tags: { data: [] } }),
      });
      expect(repo.replaceLinks).toHaveBeenCalledWith({ taskId: "t1", links: { tags: [] } });
      expect(events(TodosEvent.TaskLinksChanged)[0][1]).toMatchObject({ changes: ["tags"] });
    });

    it("refuses a change of an immutable link", async () => {
      await expect(
        service.patchLinksFromDTO({ data: linksData({ project: { data: { type: "projects", id: "p9" } } }) }),
      ).rejects.toThrow(new BadRequestException("project cannot be changed"));
      expect(repo.replaceLinks).not.toHaveBeenCalled();
    });

    it("refuses a body that leaves out a required changeable link", async () => {
      const required = {
        ...config,
        relationships: config.relationships.map((entry) =>
          entry.key === "tags" ? { ...entry, required: true } : entry,
        ),
      };
      const strict = new TaskService(
        jsonApi as any,
        repo as any,
        queue as any,
        cls as any,
        emitter as any,
        descriptor,
        required,
      );
      await expect(strict.patchLinksFromDTO({ data: linksData({}) })).rejects.toThrow(
        new BadRequestException("tags is required"),
      );
      expect(repo.replaceLinks).not.toHaveBeenCalled();
    });

    it("an immutable link absent from the body is kept", async () => {
      await service.patchLinksFromDTO({ data: linksData({ tags: { data: [{ type: "tags", id: "g2" }] } }) });
      expect(repo.replaceLinks).toHaveBeenCalledWith({ taskId: "t1", links: { tags: ["g2"] } });
    });
  });

  describe("setCompleted", () => {
    it("writes and notifies only when the stored value differs", async () => {
      thenAfter({ ...before, completed: true });
      await service.setCompleted({ taskId: "t1", completed: true });
      repo.findTask.mockReset();
      repo.findTask.mockResolvedValue({ ...before, completed: true });
      await service.setCompleted({ taskId: "t1", completed: true });
      expect(repo.setCompleted).toHaveBeenCalledTimes(1);
      expect(queue.add).toHaveBeenCalledTimes(1);
    });

    it("refuses a non-boolean value", async () => {
      await expect(service.setCompleted({ taskId: "t1", completed: "yes" as any })).rejects.toBeInstanceOf(
        BadRequestException,
      );
      expect(repo.setCompleted).not.toHaveBeenCalled();
    });

    it("the same complete request arriving twice completes once and notifies once", async () => {
      repo.findTask.mockReset();
      repo.findTask
        .mockResolvedValueOnce({ ...before, completed: false })
        .mockResolvedValue({ ...before, completed: true });
      await service.setCompleted({ taskId: "t1", completed: true });
      await service.setCompleted({ taskId: "t1", completed: true });
      expect(repo.setCompleted).toHaveBeenCalledTimes(1);
      expect(queue.add).toHaveBeenCalledTimes(1);
      expect(emitter.emit.mock.calls.filter(([event]) => event === TodosEvent.TaskCompleted)).toHaveLength(1);
    });

    it("announces nothing when a simultaneous request won", async () => {
      repo.setCompleted.mockResolvedValueOnce(false);
      repo.findTask.mockReset();
      repo.findTask
        .mockResolvedValueOnce({ ...before, completed: false })
        .mockResolvedValue({ ...before, completed: true });
      await service.setCompleted({ taskId: "t1", completed: true });
      expect(emitter.emit).not.toHaveBeenCalled();
      expect(queue.add).not.toHaveBeenCalled();
    });
  });

  describe("findTaskEntity", () => {
    it("returns the task read with the read rule, or null", async () => {
      await expect(service.findTaskEntity({ taskId: "t1" })).resolves.toBe(before);
      expect(repo.findTask).toHaveBeenCalledWith({ taskId: "t1" });
      repo.findTask.mockResolvedValue(undefined as any);
      await expect(service.findTaskEntity({ taskId: "t1" })).resolves.toBeNull();
    });
  });

  it("a completion made by a simultaneous request is not announced by another write", async () => {
    thenAfter({ ...before, assignee: { id: "a2" }, completed: true });
    await service.setAssignee({ taskId: "t1", assigneeId: "a2" });
    expect(events(TodosEvent.TaskCompleted)).toHaveLength(0);
    expect(queue.add).not.toHaveBeenCalledWith("task_completed", expect.anything(), expect.anything());
  });

  describe("assignee", () => {
    it("setAssignee to someone new writes, announces and notifies", async () => {
      thenAfter({ ...before, assignee: { id: "a2" } });
      await service.setAssignee({ taskId: "t1", assigneeId: "a2" });
      expect(repo.setAssignee).toHaveBeenCalledWith({ taskId: "t1", assigneeId: "a2" });
      expect(events(TodosEvent.TaskAssigneeChanged)).toHaveLength(1);
      expect(queue.add).toHaveBeenCalledWith(
        "task_assigned",
        { taskId: "t1", actorId: "actor", companyId: "c1", recipientId: "a2" },
        jobId("task_assigned"),
      );
    });

    it("setAssignee to the stored assignee writes nothing", async () => {
      await service.setAssignee({ taskId: "t1", assigneeId: "a1" });
      expect(repo.setAssignee).not.toHaveBeenCalled();
      expect(emitter.emit).not.toHaveBeenCalled();
    });

    it("setAssignee to the actor writes and announces without a job", async () => {
      thenAfter({ ...before, assignee: { id: "actor" } });
      await service.setAssignee({ taskId: "t1", assigneeId: "actor" });
      expect(repo.setAssignee).toHaveBeenCalled();
      expect(events(TodosEvent.TaskAssigneeChanged)).toHaveLength(1);
      expect(queue.add).not.toHaveBeenCalled();
    });

    it("clearAssignee removes a stored assignee", async () => {
      thenAfter({ ...before, assignee: undefined });
      await service.clearAssignee({ taskId: "t1" });
      expect(repo.clearAssignee).toHaveBeenCalledWith({ taskId: "t1" });
      expect(events(TodosEvent.TaskAssigneeChanged)).toHaveLength(1);
      expect(queue.add).not.toHaveBeenCalled();
    });

    it("clearAssignee without an assignee writes nothing", async () => {
      repo.findTask.mockResolvedValue({ ...before, assignee: undefined });
      await service.clearAssignee({ taskId: "t1" });
      expect(repo.clearAssignee).not.toHaveBeenCalled();
      expect(emitter.emit).not.toHaveBeenCalled();
    });
  });

  it("deleteTask deletes with the comments and announces the task read before", async () => {
    await service.deleteTask({ taskId: "t1" });
    expect(repo.deleteWithComments).toHaveBeenCalledWith({ taskId: "t1" });
    expect(emitter.emit).toHaveBeenCalledWith(TodosEvent.TaskDeleted, {
      task: before,
      actorId: "actor",
      companyId: "c1",
      changes: [],
    });
  });

  it("copies the request language into the notification job", async () => {
    const values: Record<string, unknown> = { userId: "actor", companyId: "c1", language: "it" };
    cls.get.mockImplementation(((key: string) => values[key]) as any);
    thenAfter({ ...before, completed: true });
    await service.setCompleted({ taskId: "t1", completed: true });
    expect(queue.add).toHaveBeenCalledWith(
      "task_completed",
      { taskId: "t1", actorId: "actor", companyId: "c1", language: "it" },
      jobId("task_completed"),
    );
  });

  describe("inherited names route through the package's own methods", () => {
    it("findById reads with the read rule", async () => {
      await expect(service.findById({ id: "t1" })).resolves.toEqual({ doc: true });
      expect(repo.findTask).toHaveBeenCalledWith({ taskId: "t1" });
      expect(jsonApi.buildSingle).toHaveBeenCalledWith(descriptor.model, before);
    });

    it("delete removes the comments too and announces the task", async () => {
      await service.delete({ id: "t1" });
      expect(repo.deleteWithComments).toHaveBeenCalledWith({ taskId: "t1" });
      expect(events(TodosEvent.TaskDeleted)).toHaveLength(1);
    });

    it("findByRelated lists a configured link through findByLinked", async () => {
      await service.findByRelated({ relationship: "tags", id: "g1", query: {}, sort: "-priority" });
      expect(repo.findByLinked).toHaveBeenCalledWith(
        expect.objectContaining({ key: "tags", relatedId: "g1", orderByFields: [expect.anything()] }),
      );
    });

    it("findByRelated lists owner and assignee through findByUser", async () => {
      await service.findByRelated({ relationship: "owner", id: "u2", query: {} });
      expect(repo.findByUser).toHaveBeenLastCalledWith(expect.objectContaining({ userId: "u2", creator: true }));
      await service.findByRelated({ relationship: "assignee", id: "u2", query: {} });
      expect(repo.findByUser).toHaveBeenLastCalledWith(expect.objectContaining({ userId: "u2", creator: false }));
    });

    it("findByRelated passes the completed and priority filters through", async () => {
      await service.findByRelated({
        relationship: "tags",
        id: "g1",
        query: {},
        completedFilter: "completed",
        filterPriority: ["high"],
      });
      expect(repo.findByLinked).toHaveBeenLastCalledWith(
        expect.objectContaining({ completedFilter: "completed", filterPriority: ["high"] }),
      );
      await service.findByRelated({
        relationship: "owner",
        id: "u2",
        query: { completedFilter: "overdue", filterPriority: "high,low" },
      });
      expect(repo.findByUser).toHaveBeenLastCalledWith(
        expect.objectContaining({ completedFilter: "overdue", filterPriority: ["high", "low"] }),
      );
    });

    it("findByRelated refuses an unknown relationship or several ids", async () => {
      await expect(service.findByRelated({ relationship: "nope", id: "x", query: {} })).rejects.toBeInstanceOf(
        BadRequestException,
      );
      await expect(service.findByRelated({ relationship: "tags", id: ["a", "b"], query: {} })).rejects.toBeInstanceOf(
        BadRequestException,
      );
      expect(repo.findByLinked).not.toHaveBeenCalled();
    });

    it("find reads the filters from the query string (the handler factory passes only query)", async () => {
      await service.find({ query: { completedFilter: "overdue", filterPriority: "high,low" } });
      const params = repo.findFiltered.mock.calls[0][0];
      expect(params.completedFilter).toBe("overdue");
      expect(params.filterPriority).toEqual(["high", "low"]);
    });
  });

  describe("setReadOnlyLink", () => {
    it("writes the read-only link and announces it", async () => {
      thenAfter({ ...before, source: { id: "s1" } });
      await service.setReadOnlyLink({ taskId: "t1", key: "source", ids: ["s1"] });
      expect(repo.setReadOnlyLink).toHaveBeenCalledWith({ taskId: "t1", key: "source", ids: ["s1"] });
      expect(events(TodosEvent.TaskLinksChanged)[0][1]).toMatchObject({ changes: ["source"] });
    });

    it("setReadOnlyLink refuses a key that is not readOnly", async () => {
      await expect(service.setReadOnlyLink({ taskId: "t1", key: "project", ids: ["p2"] })).rejects.toBeInstanceOf(
        BadRequestException,
      );
      await expect(service.setReadOnlyLink({ taskId: "t1", key: "nope", ids: ["p2"] })).rejects.toBeInstanceOf(
        BadRequestException,
      );
      expect(repo.setReadOnlyLink).not.toHaveBeenCalled();
    });
  });

  describe("a linked id from another company", () => {
    it.each([
      ["create", (s: TaskService) => s.createFromDTO({ data: postData() as any }), "create"],
      [
        "put",
        (s: TaskService) => s.putFromDTO({ data: { type: "tasks", id: "t1", attributes: { name: "A" } } as any }),
        "put",
      ],
      [
        "replaceLinks",
        (s: TaskService) =>
          s.patchLinksFromDTO({
            data: { type: "tasks", id: "t1", relationships: { tags: { data: [{ type: "tags", id: "g9" }] } } } as any,
          }),
        "replaceLinks",
      ],
      ["setAssignee", (s: TaskService) => s.setAssignee({ taskId: "t1", assigneeId: "a9" }), "setAssignee"],
    ] as const)("%s rejects with the 400, announces nothing and adds no job", async (_name, call, method) => {
      const refusal = new BadRequestException("One or more related nodes do not exist.");
      (repo[method] as any).mockRejectedValueOnce(refusal);
      await expect(call(service)).rejects.toBe(refusal);
      expect(emitter.emit).not.toHaveBeenCalled();
      expect(queue.add).not.toHaveBeenCalled();
    });
  });

  it("opens a task whose creator or assignee user is gone", async () => {
    const orphan = { ...before, owner: undefined, assignee: undefined };
    repo.findTask.mockResolvedValue(orphan);
    await expect(service.findTask({ taskId: "t1" })).resolves.toEqual({ doc: true });
    expect(jsonApi.buildSingle).toHaveBeenCalledWith(descriptor.model, orphan);
  });

  describe("findLinkedElements", () => {
    it("lists the configured links of the task", async () => {
      await expect(service.findLinkedElements({ taskId: "t1" })).resolves.toEqual([
        { type: "projects", id: "p1" },
        { type: "tags", id: "g1" },
      ]);
    });

    it("is empty for a missing task", async () => {
      repo.findTask.mockResolvedValue(null);
      await expect(service.findLinkedElements({ taskId: "t1" })).resolves.toEqual([]);
    });
  });

  describe("lists", () => {
    it.each([
      ["find", (s: TaskService, q: any) => s.find(q), "findFiltered"],
      [
        "findByLinked",
        (s: TaskService, q: any) => s.findByLinked({ ...q, key: "project", relatedId: "p1" }),
        "findByLinked",
      ],
      ["findByUser", (s: TaskService, q: any) => s.findByUser({ ...q, userId: "u2" }), "findByUser"],
    ] as const)("%s validates the sort and passes the filters", async (_name, call, method) => {
      await call(service, { query: {}, sort: "-priority", filterPriority: ["high"], completedFilter: "overdue" });
      const params = (repo[method] as any).mock.calls[0][0];
      expect(params.orderByFields).toEqual([expect.objectContaining({ field: "priority" })]);
      expect(params.filterPriority).toEqual(["high"]);
      expect(params.completedFilter).toBe("overdue");
      expect(jsonApi.buildList).toHaveBeenCalledWith(descriptor.model, [], expect.anything());
      await expect(call(service, { query: {}, sort: "-content" })).rejects.toBeInstanceOf(BadRequestException);
    });
  });
});
