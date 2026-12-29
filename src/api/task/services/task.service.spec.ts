import "reflect-metadata";
import { BadRequestException, ConflictException, NotFoundException, ForbiddenException } from "@nestjs/common";
import {
  type JsonApiDTOData,
  entityDescriptorRegistry,
  entityTenancyRegistry,
  type JsonApiService,
  type SecurityService,
} from "@carlonicora/nestjs-neo4jsonapi";
import type { EventEmitter2 } from "@nestjs/event-emitter";
import type { Queue } from "bullmq";
import { AsyncLocalStorage } from "node:async_hooks";
import { ClsService } from "nestjs-cls";
import { afterEach, beforeEach, describe, expect, it, vi, type Mocked } from "vitest";
import { TODOS_MODULE_IDS } from "../../../shared/todos.module.ids";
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
  timeline: true,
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
    | "findStoredTask"
    | "findReadableLinkedIds"
    | "isVisible"
    | "removeFromRelationship"
    | "addToRelationship"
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
  let jsonApi: Mocked<Pick<JsonApiService, "buildSingle" | "buildList" | "buildEmpty">>;
  let queue: Mocked<Pick<Queue, "add">>;
  let emitter: Mocked<Pick<EventEmitter2, "emit">>;
  let cls: Mocked<Pick<ClsService, "get">>;
  let rbac: { can: ReturnType<typeof vi.fn> };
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
      // No record link in this configuration: the stored task and the visible one are the same.
      findStoredTask: vi.fn((params: { taskId: string }) => repo.findTask(params)) as any,
      findReadableLinkedIds: vi.fn(async (params: { ids: string[] }) => params.ids) as any,
      isVisible: vi.fn().mockResolvedValue(true),
      removeFromRelationship: vi.fn().mockResolvedValue(undefined),
      addToRelationship: vi.fn().mockResolvedValue(undefined),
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
      buildEmpty: vi.fn().mockResolvedValue({ data: null }),
    };
    queue = { add: vi.fn().mockResolvedValue(undefined) as any };
    emitter = { emit: vi.fn() };
    rbac = { can: vi.fn().mockResolvedValue(true) };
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
      { loadRoles: vi.fn() } as any,
      rbac as any,
    );
  });

  afterEach(() => {
    for (const label of ["Task", "Project", "Tag", "Source"]) entityTenancyRegistry.unregister(label);
    entityDescriptorRegistry.unregister("tasks");
  });

  describe("without Read on Tasks", () => {
    const data = { type: "tasks", id: "t1", attributes: { name: "N" }, relationships: {} } as any;
    const writes: Record<string, (s: TaskService) => Promise<unknown>> = {
      createFromDTO: (s) => s.createFromDTO({ data }),
      putFromDTO: (s) => s.putFromDTO({ data }),
      patchFromDTO: (s) => s.patchFromDTO({ data }),
      patchLinksFromDTO: (s) => s.patchLinksFromDTO({ data }),
      setCompleted: (s) => s.setCompleted({ taskId: "t1", completed: true }),
      setAssignee: (s) => s.setAssignee({ taskId: "t1", assigneeId: "a2" }),
      clearAssignee: (s) => s.clearAssignee({ taskId: "t1" }),
      deleteTask: (s) => s.deleteTask({ taskId: "t1" }),
    };

    it.each(Object.keys(writes))("%s answers 403 and writes nothing", async (name) => {
      rbac.can.mockResolvedValue(false);
      await expect(writes[name](service)).rejects.toBeInstanceOf(ForbiddenException);
      expect(rbac.can).toHaveBeenCalledWith({ userId: "actor", moduleId: TODOS_MODULE_IDS.Task, action: "read" });
      for (const write of [
        "create",
        "put",
        "patch",
        "replaceLinks",
        "setAssignee",
        "clearAssignee",
        "setCompleted",
        "deleteWithComments",
      ])
        expect((repo as any)[write]).not.toHaveBeenCalled();
      expect(repo.findTask).not.toHaveBeenCalled();
    });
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

  describe("the planned slot", () => {
    const nine = "2026-12-07T09:00:00.000Z";
    const ten = "2026-12-07T10:00:00.000Z";
    const write = (attributes: Record<string, unknown>): JsonApiDTOData => ({
      type: "tasks",
      id: "t1",
      attributes,
      relationships: {},
    });
    /** A new object per call: the framework never returns the same Date twice. */
    const slot = () => ({ startsAt: new Date(nine), endsAt: new Date(ten) });

    /** The stored task has the slot 09:00 to 10:00; `changes` is what the read after the write differs by. */
    const storeSlot = (changes: Record<string, any> = {}) => {
      before = { ...before, ...slot() };
      thenAfter({ ...before, ...slot(), ...changes });
    };

    const refused = async (call: Promise<unknown>) => {
      await expect(call).rejects.toBeInstanceOf(BadRequestException);
      expect(repo.create).not.toHaveBeenCalled();
      expect(repo.put).not.toHaveBeenCalled();
      expect(repo.patch).not.toHaveBeenCalled();
      expect(emitter.emit).not.toHaveBeenCalled();
    };

    it.each([
      ["only a start", { startsAt: nine }],
      ["only an end", { endsAt: ten }],
      ["an end before the start", { startsAt: ten, endsAt: nine }],
      ["an end equal to the start", { startsAt: nine, endsAt: nine }],
      ["an end equal to the start in another offset", { startsAt: nine, endsAt: "2026-12-07T10:00:00+01:00" }],
      ["an end that cannot be compared", { startsAt: nine, endsAt: "tomorrow" }],
      ["a day that does not exist", { startsAt: "2026-02-30T09:00:00Z", endsAt: ten }],
      ["a reversed slot in the short ISO forms", { startsAt: "2026-12-07T10Z", endsAt: "20261207T093000Z" }],
    ])("create and PUT refuse %s", async (_name, attributes) => {
      const data = write({ name: "A", ...attributes });
      await refused(service.createFromDTO({ data }));
      await refused(service.putFromDTO({ data }));
    });

    it("create writes a valid slot as it was sent", async () => {
      await service.createFromDTO({ data: write({ name: "A", startsAt: nine, endsAt: ten }) });
      expect(repo.create).toHaveBeenCalledWith(expect.objectContaining({ startsAt: nine, endsAt: ten }));
    });

    it.each([
      ["only an end before the stored start", { endsAt: "2026-12-07T08:00:00.000Z" }],
      ["only a start after the stored end", { startsAt: "2026-12-07T11:00:00.000Z" }],
      ["only the start cleared", { startsAt: null }],
      ["only the end cleared", { endsAt: null }],
    ])("PATCH refuses %s", async (_name, attributes) => {
      storeSlot();
      await refused(service.patchFromDTO({ data: write(attributes) }));
    });

    it.each([
      ["both cleared", { startsAt: null, endsAt: null }],
      ["only a later end", { endsAt: "2026-12-08T10:00:00.000Z" }],
    ])("PATCH accepts %s", async (_name, attributes) => {
      storeSlot();
      await service.patchFromDTO({ data: write(attributes) });
      expect(repo.patch).toHaveBeenCalledWith({ id: "t1", ...attributes });
    });

    it("passes a sent slot on as it was written: the repository converts it", async () => {
      const sent = { startsAt: "2026-12-07 09:30:00", endsAt: "2026-12-07T11.5+01" };
      await service.createFromDTO({ data: write({ name: "A", ...sent }) });
      expect(repo.create).toHaveBeenCalledWith(expect.objectContaining(sent));
      storeSlot();
      await service.patchFromDTO({ data: write({ endsAt: "2026-12-07T09:30:00" }) });
      expect(repo.patch).toHaveBeenCalledWith({ id: "t1", endsAt: "2026-12-07T09:30:00" });
    });

    it("PATCH takes an end present with no value as not sent, as the repository does", async () => {
      storeSlot();
      await service.patchFromDTO({ data: write({ startsAt: "2026-12-07T09:30:00.000Z", endsAt: undefined }) });
      expect(repo.patch).toHaveBeenCalledTimes(1);
    });

    it("PATCH of another field on a task without a slot is not checked", async () => {
      await service.patchFromDTO({ data: write({ name: "B" }) });
      expect(repo.patch).toHaveBeenCalledWith({ id: "t1", name: "B" });
    });

    it("PUT without the slot clears it", async () => {
      storeSlot({ startsAt: undefined, endsAt: undefined });
      await service.putFromDTO({ data: write({ name: "A" }) });
      expect(repo.put).toHaveBeenCalledWith(expect.objectContaining({ startsAt: null, endsAt: null }));
    });

    it("announces a changed start", async () => {
      storeSlot({ startsAt: new Date("2026-12-07T08:00:00.000Z") });
      await service.patchFromDTO({ data: write({ startsAt: "2026-12-07T08:00:00.000Z" }) });
      expect(events(TodosEvent.TaskUpdated)[0][1]).toMatchObject({ changes: ["startsAt"] });
    });

    it("does not announce an unchanged slot when the task is renamed", async () => {
      storeSlot({ name: "B" });
      await service.patchFromDTO({ data: write({ name: "B" }) });
      expect(events(TodosEvent.TaskUpdated)[0][1]).toMatchObject({ changes: ["name"] });
    });
  });

  describe("without the timeline", () => {
    const offConfig: TodosModuleConfig = { ...config, timeline: undefined };
    const slot = { startsAt: "2026-12-07T09:00:00.000Z", endsAt: "2026-12-07T10:00:00.000Z" };
    const write = (attributes: Record<string, unknown>): JsonApiDTOData => ({
      type: "tasks",
      id: "t1",
      attributes,
      relationships: {},
    });

    beforeEach(() => {
      descriptor = buildTaskDescriptor(offConfig);
      service = new TaskService(
        jsonApi as any,
        repo as any,
        queue as any,
        cls as any,
        emitter as any,
        descriptor,
        offConfig,
        { loadRoles: vi.fn() } as any,
        rbac as any,
      );
    });

    it.each([
      ["a slot", slot],
      ["only a start", { startsAt: slot.startsAt }],
      ["only an end", { endsAt: slot.endsAt }],
    ])("refuses %s on every write", async (_name, attributes) => {
      const data = write({ name: "A", ...attributes });
      for (const call of [
        () => service.createFromDTO({ data }),
        () => service.putFromDTO({ data }),
        () => service.patchFromDTO({ data }),
      ])
        await expect(call()).rejects.toBeInstanceOf(BadRequestException);
      expect(repo.create).not.toHaveBeenCalled();
      expect(repo.put).not.toHaveBeenCalled();
      expect(repo.patch).not.toHaveBeenCalled();
    });

    it("writes the rest of a task, and never touches a stored slot", async () => {
      await service.createFromDTO({ data: write({ name: "A", startsAt: null, endsAt: null }) });
      await service.putFromDTO({ data: write({ name: "A" }) });
      await service.patchFromDTO({ data: write({ name: "B", startsAt: null }) });
      expect(repo.patch).toHaveBeenCalledWith({ id: "t1", name: "B" });
      for (const written of [repo.create, repo.put, repo.patch])
        for (const field of ["startsAt", "endsAt"]) expect(written.mock.calls[0][0]).not.toHaveProperty(field);
    });

    it("refuses a date window and answers a list without one", async () => {
      const query = { windowFrom: "2026-12-04", windowTo: "2027-01-14" };
      await expect(service.find({ query })).rejects.toBeInstanceOf(BadRequestException);
      expect(repo.findFiltered).not.toHaveBeenCalled();
      await service.find({ query: {} });
      expect(repo.findFiltered).toHaveBeenCalledTimes(1);
    });
  });

  describe("the date window", () => {
    const lists: Array<[string, (query: any) => Promise<unknown>, () => any]> = [
      ["find", (query) => service.find({ query }), () => repo.findFiltered],
      ["findByUser", (query) => service.findByUser({ query, userId: "u2" }), () => repo.findByUser],
      [
        "findByLinked",
        (query) => service.findByLinked({ query, key: "tags", relatedId: "g1" }),
        () => repo.findByLinked,
      ],
    ];

    it.each(lists)("%s passes a valid window on", async (_name, list, read) => {
      const window = { windowFrom: "2026-12-04", windowTo: "2027-01-14" };
      await list(window);
      expect(read()).toHaveBeenCalledWith(expect.objectContaining(window));
    });

    it.each(lists)("%s passes no window when none is asked for", async (_name, list, read) => {
      await list({});
      expect(read().mock.calls[0][0]).not.toHaveProperty("windowFrom");
      expect(read().mock.calls[0][0]).not.toHaveProperty("windowTo");
    });

    it.each(lists)("%s refuses a window that is not two dates in order", async (_name, list, read) => {
      for (const query of [
        { windowFrom: "2026-12-04" },
        { windowTo: "2026-12-04" },
        { windowFrom: "2026-12-04", windowTo: "2026-12-03" },
        { windowFrom: "2026-13-40", windowTo: "2027-01-14" },
        { windowFrom: "2026-02-30", windowTo: "2027-01-14" },
        { windowFrom: "yesterday", windowTo: "2027-01-14" },
        { windowFrom: ["2026-12-04"], windowTo: "2027-01-14" },
        { windowFrom: "", windowTo: "" },
      ])
        await expect(list(query)).rejects.toBeInstanceOf(BadRequestException);
      expect(read()).not.toHaveBeenCalled();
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
        { loadRoles: vi.fn() } as any,
        rbac as any,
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

describe("TaskService with record links", () => {
  const orderMeta = { type: "orders", endpoint: "orders", nodeName: "order", labelName: "Order" };
  const quoteMeta = { type: "quotes", endpoint: "quotes", nodeName: "quote", labelName: "Quote" };
  const logMeta = { type: "logs", endpoint: "logs", nodeName: "log", labelName: "Log" };
  const recordConfig: TodosModuleConfig = {
    taskPath: () => "/x",
    relationships: [
      {
        key: "orders",
        model: orderMeta,
        relationship: "RELATES_TO",
        direction: "out",
        cardinality: "many",
        access: "record",
        dtoKey: "orderList",
      },
      {
        key: "quotes",
        model: quoteMeta,
        relationship: "RELATES_TO",
        direction: "out",
        cardinality: "many",
        access: "record",
      },
      { key: "tags", model: tagMeta, relationship: "TAGGED", direction: "out", cardinality: "many" },
      {
        key: "sources",
        model: sourceMeta,
        relationship: "DERIVED_FROM",
        direction: "out",
        cardinality: "many",
        access: "record",
        readOnly: true,
      },
      {
        key: "logs",
        model: logMeta,
        relationship: "FOR_TASK",
        direction: "in",
        cardinality: "many",
        access: "record",
        grantOnly: true,
      },
    ],
  };

  type State = { visible: any; stored: any };

  let descriptor: ReturnType<typeof buildTaskDescriptor>;
  let repo: RepoMock;
  let jsonApi: { buildSingle: any; buildList: any; buildEmpty: any; fieldAccessResolver: any };
  let queue: Mocked<Pick<Queue, "add">>;
  let emitter: Mocked<Pick<EventEmitter2, "emit">>;
  let cls: ClsService;
  let security: Mocked<Pick<SecurityService, "loadRoles">>;
  let service: TaskService;
  /** What the repository reads now, and after the next write (unchanged when not set). */
  let state: State;
  let after: State | undefined;

  const refs = (ids: string[]) => ids.map((id) => ({ id }));
  const task = (orders: string[], extra: Record<string, any> = {}) => ({
    id: "t1",
    name: "A",
    content: "[]",
    completed: false,
    owner: { id: "owner" },
    assignee: { id: "a1" },
    orders: refs(orders),
    quotes: [],
    tags: refs(["g1"]),
    sources: [],
    ...extra,
  });
  const linked = (type: string, ids: string[]) => ({ data: ids.map((id) => ({ type, id })) });
  const dto = (parts: Record<string, any>) => ({ type: "tasks", id: "t1", ...parts }) as any;
  const events = (name: string) => emitter.emit.mock.calls.filter(([event]) => event === name);
  const as = <T>(userId: string, fn: () => Promise<T>): Promise<T> =>
    cls.run(async () => {
      cls.set("userId", userId);
      cls.set("companyId", "c1");
      return fn();
    });

  beforeEach(() => {
    descriptor = buildTaskDescriptor(recordConfig);
    state = { visible: task(["o1"]), stored: task(["o1", "o2"]) };
    after = undefined;
    const readable = ["o1", "o3", "q1"];
    const write = <T>(result: T) =>
      vi.fn(async () => {
        if (after) state = after;
        return result;
      }) as any;
    repo = {
      findTask: vi.fn(async () => state.visible) as any,
      findStoredTask: vi.fn(async () => state.stored) as any,
      findReadableLinkedIds: vi.fn(async (params: { ids: string[] }) =>
        params.ids.filter((id) => readable.includes(id)),
      ) as any,
      isVisible: vi.fn().mockResolvedValue(true),
      findFiltered: vi.fn().mockResolvedValue([]),
      findByLinked: vi.fn().mockResolvedValue([]),
      findByUser: vi.fn().mockResolvedValue([]),
      create: write(undefined),
      put: write(undefined),
      patch: write(undefined),
      replaceLinks: write(undefined),
      setAssignee: write(undefined),
      clearAssignee: write(undefined),
      setCompleted: write(true),
      deleteWithComments: write(undefined),
      setReadOnlyLink: write(undefined),
      removeFromRelationship: write(undefined),
      addToRelationship: write(undefined),
    };
    jsonApi = {
      buildSingle: vi.fn(async (_model: unknown, record: unknown) => ({ data: record })),
      buildList: vi.fn(),
      buildEmpty: vi.fn(async () => ({ data: null })),
      fieldAccessResolver: { allows: vi.fn(async () => false) },
    };
    queue = { add: vi.fn().mockResolvedValue(undefined) as any };
    emitter = { emit: vi.fn() };
    cls = new ClsService(new AsyncLocalStorage());
    security = { loadRoles: vi.fn().mockResolvedValue(undefined) };
    service = new TaskService(
      jsonApi as any,
      repo as any,
      queue as any,
      cls,
      emitter as any,
      descriptor,
      recordConfig,
      security as any,
      { can: vi.fn().mockResolvedValue(true) } as any,
    );
  });

  afterEach(() => {
    for (const label of ["Task", "Order", "Quote", "Tag", "Source", "Log"]) entityTenancyRegistry.unregister(label);
    entityDescriptorRegistry.unregister("tasks");
  });

  const patchLinks = (relationships: Record<string, any>) =>
    as("actor", () => service.patchLinksFromDTO({ data: dto({ relationships }) }));

  it("keeps hidden links when the user replaces the visible ones", async () => {
    await patchLinks({ orderList: linked("orders", ["o3"]) });
    expect(repo.replaceLinks).toHaveBeenCalledWith({
      taskId: "t1",
      links: { orders: ["o3", "o2"], quotes: [], tags: [] },
    });
    expect(repo.findReadableLinkedIds).toHaveBeenCalledWith({ key: "orders", ids: ["o3"] });
  });

  it("keeps hidden links on a links PATCH that leaves the link out", async () => {
    await patchLinks({ quotes: linked("quotes", ["q1"]) });
    expect(repo.replaceLinks).toHaveBeenCalledWith({
      taskId: "t1",
      links: { orders: ["o2"], quotes: ["q1"], tags: [] },
    });
  });

  it("keeps hidden links on PUT, also when the body leaves the link out", async () => {
    await as("actor", () =>
      service.putFromDTO({
        data: dto({ attributes: { name: "A" }, relationships: { orderList: linked("orders", ["o3"]) } }),
      }),
    );
    expect(repo.put.mock.calls[0][0]).toMatchObject({ orders: ["o3", "o2"], quotes: [] });
    await as("actor", () => service.putFromDTO({ data: dto({ attributes: { name: "A" } }) }));
    expect(repo.put.mock.calls[1][0]).toMatchObject({ orders: ["o2"], quotes: [] });
  });

  it("patchFromDTO keeps hidden links when links are sent", async () => {
    await as("actor", () =>
      service.patchFromDTO({ data: dto({ relationships: { orderList: linked("orders", ["o3"]) } }) }),
    );
    expect(repo.patch).toHaveBeenCalledWith({ id: "t1", orders: ["o3", "o2"] });
    await as("actor", () => service.patchFromDTO({ data: dto({ attributes: { name: "B" } }) }));
    expect(repo.patch).toHaveBeenLastCalledWith({ id: "t1", name: "B" });
  });

  it.each([
    ["setCompleted", (s: TaskService) => s.setCompleted({ taskId: "t1", completed: false }), {}],
    ["setAssignee", (s: TaskService) => s.setAssignee({ taskId: "t1", assigneeId: "a1" }), {}],
    ["clearAssignee", (s: TaskService) => s.clearAssignee({ taskId: "t1" }), { assignee: undefined }],
  ])("a request that changes nothing answers with the visible links only: %s", async (_name, call, extra) => {
    state = { visible: task(["o1"], extra), stored: task(["o1", "o2"], extra) };
    await expect(as("actor", () => call(service))).resolves.toEqual({ data: state.visible });
    expect(jsonApi.buildSingle).toHaveBeenCalledTimes(1);
    expect(jsonApi.buildSingle).toHaveBeenCalledWith(descriptor.model, state.visible);
    expect(emitter.emit).not.toHaveBeenCalled();
  });

  it("a write answers with the visible links only", async () => {
    after = { visible: task(["o1"], { name: "B" }), stored: task(["o1", "o2"], { name: "B" }) };
    const answer = await as("actor", () => service.patchFromDTO({ data: dto({ attributes: { name: "B" } }) }));
    expect(answer).toEqual({ data: after.visible });
    expect(events(TodosEvent.TaskUpdated)[0][1]).toMatchObject({ task: after.stored });
  });

  it("answers not found, and announces nothing, when the task was deleted meanwhile", async () => {
    after = { visible: null, stored: null };
    await expect(as("actor", () => service.setAssignee({ taskId: "t1", assigneeId: "a2" }))).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(emitter.emit).not.toHaveBeenCalled();
    expect(queue.add).not.toHaveBeenCalled();
    expect(jsonApi.buildEmpty).not.toHaveBeenCalled();
  });

  it("answers not found and writes nothing when the task goes between the two reads", async () => {
    state = { visible: task(["o1"]), stored: null };
    await expect(patchLinks({ orderList: linked("orders", ["o1"]) })).rejects.toBeInstanceOf(NotFoundException);
    expect(repo.replaceLinks).not.toHaveBeenCalled();
  });

  it("accepts a stored link sent back after access to it was lost", async () => {
    await patchLinks({ orderList: linked("orders", ["o1", "o2"]) });
    expect(repo.replaceLinks).toHaveBeenCalledWith({
      taskId: "t1",
      links: { orders: ["o1", "o2"], quotes: [], tags: [] },
    });
  });

  it.each([
    [
      "PATCH links",
      (s: TaskService) =>
        s.patchLinksFromDTO({ data: dto({ relationships: { orderList: linked("orders", ["o1", "o9"]) } }) }),
    ],
    [
      "PUT",
      (s: TaskService) =>
        s.putFromDTO({
          data: dto({ attributes: { name: "A" }, relationships: { orderList: linked("orders", ["o9"]) } }),
        }),
    ],
    [
      "PATCH",
      (s: TaskService) => s.patchFromDTO({ data: dto({ relationships: { orderList: linked("orders", ["o9"]) } }) }),
    ],
    [
      "create",
      (s: TaskService) =>
        s.createFromDTO({
          data: dto({ attributes: { name: "A" }, relationships: { orderList: linked("orders", ["o9"]) } }),
        }),
    ],
  ])("answers not found for a new link the user cannot read: %s", async (_name, call) => {
    await expect(as("actor", () => call(service))).rejects.toThrow(new NotFoundException("Linked record not found"));
    for (const write of [repo.create, repo.put, repo.patch, repo.replaceLinks, repo.setCompleted])
      expect(write).not.toHaveBeenCalled();
    expect(emitter.emit).not.toHaveBeenCalled();
  });

  it("drops duplicate ids", async () => {
    await patchLinks({ orderList: linked("orders", ["o1", "o1"]) });
    expect(repo.replaceLinks).toHaveBeenCalledWith({
      taskId: "t1",
      links: { orders: ["o1", "o2"], quotes: [], tags: [] },
    });
  });

  it("answers { data: null } when the save ends the saver's access, after announcing the change", async () => {
    after = { visible: null, stored: task(["o2"]) };
    await expect(patchLinks({ orderList: linked("orders", []) })).resolves.toEqual({ data: null });
    expect(jsonApi.buildSingle).not.toHaveBeenCalled();
    expect(events(TodosEvent.TaskLinksChanged)[0][1]).toMatchObject({ task: after.stored, changes: ["orders"] });
    expect(emitter.emit.mock.invocationCallOrder[0]).toBeLessThan(jsonApi.buildEmpty.mock.invocationCallOrder[0]);
  });

  it("queues the assignment of the new assignee even when the saver loses access", async () => {
    after = { visible: null, stored: task(["o1", "o2"], { assignee: { id: "a2" } }) };
    await expect(as("actor", () => service.setAssignee({ taskId: "t1", assigneeId: "a2" }))).resolves.toEqual({
      data: null,
    });
    expect(queue.add).toHaveBeenCalledWith(
      "task_assigned",
      { taskId: "t1", actorId: "actor", companyId: "c1", recipientId: "a2" },
      jobId("task_assigned"),
    );
  });

  it("does not announce hidden links as changed", async () => {
    after = { visible: task(["o1"], { name: "B" }), stored: task(["o1", "o2"], { name: "B" }) };
    await as("actor", () => service.patchFromDTO({ data: dto({ attributes: { name: "B" } }) }));
    expect(events(TodosEvent.TaskLinksChanged)).toHaveLength(0);

    after = {
      visible: task(["o1"], { name: "B" }),
      stored: task(["o1", "o2"], { name: "B", sources: refs(["s1"]) }),
    };
    await as("actor", () => service.setReadOnlyLink({ taskId: "t1", key: "sources", ids: ["s1"] }));
    expect(events(TodosEvent.TaskLinksChanged)).toHaveLength(1);
    expect(events(TodosEvent.TaskLinksChanged)[0][1]).toMatchObject({ changes: ["sources"] });
  });

  it("deleteTask announces the stored task", async () => {
    await as("actor", () => service.deleteTask({ taskId: "t1" }));
    expect(events(TodosEvent.TaskDeleted)[0][1]).toMatchObject({ task: state.stored });
  });

  it("keeps the notes of a new task for a user with Create but not Update", async () => {
    // fieldAccessResolver refuses "update" on the Task module.
    await as("actor", async () => {
      const data = await service.restrictWrites(dto({ attributes: { name: "A", content: "[1]" } }));
      await service.createFromDTO({ data });
    });
    expect(repo.create).toHaveBeenCalledWith(expect.objectContaining({ content: "[1]" }));
  });

  it.each([
    ["absent", { name: "A" }],
    // the ValidationPipe's DTO instance may carry the property with no value
    ["undefined", { name: "A", content: undefined }],
  ])("PUT without content clears the notes, as before (%s)", async (_name, attributes) => {
    await as("actor", () => service.putFromDTO({ data: dto({ attributes }) }));
    expect(repo.put.mock.calls[0][0].content).toBeNull();
  });

  it("PUT keeps the content it is sent", async () => {
    await as("actor", () => service.putFromDTO({ data: dto({ attributes: { name: "A", content: "[2]" } }) }));
    expect(repo.put.mock.calls[0][0].content).toBe("[2]");
  });

  it("lists the linked elements of the stored task for cache clearing", async () => {
    await expect(service.findLinkedElements({ taskId: "t1" })).resolves.toEqual([
      { type: "orders", id: "o1" },
      { type: "orders", id: "o2" },
      { type: "tags", id: "g1" },
    ]);
  });

  describe("the inherited relationship helpers", () => {
    const item = { type: "orders", id: "o1" };

    it("answer not found for a hidden task and write nothing", async () => {
      state = { visible: null, stored: task(["o2"]) };
      const params = { id: "t1", relationship: "orders", data: [item] };
      await expect(as("actor", () => service.addToRelationshipFromDTO(params))).rejects.toBeInstanceOf(
        NotFoundException,
      );
      await expect(as("actor", () => service.removeFromRelationshipFromDTO(params))).rejects.toBeInstanceOf(
        NotFoundException,
      );
      expect(repo.addToRelationship).not.toHaveBeenCalled();
      expect(repo.removeFromRelationship).not.toHaveBeenCalled();
    });

    const add = (ids: string[]) =>
      as("actor", () =>
        service.addToRelationshipFromDTO({
          id: "t1",
          relationship: "orders",
          data: ids.map((id) => ({ type: "orders", id })),
        }),
      );

    it("add answers not found for a record the user cannot read, and writes nothing", async () => {
      await expect(add(["o3", "o9"])).rejects.toBeInstanceOf(NotFoundException);
      expect(repo.addToRelationship).not.toHaveBeenCalled();
    });

    it("add writes only the new records and accepts a stored one", async () => {
      await add(["o2", "o3"]);
      expect(repo.addToRelationship).toHaveBeenCalledWith(
        expect.objectContaining({ relationship: "orders", items: [{ id: "o3", edgeProps: {} }] }),
      );
    });

    it("add of stored records only writes nothing and answers with the visible links", async () => {
      await expect(add(["o2"])).resolves.toEqual({ data: task(["o1"]) });
      expect(repo.addToRelationship).not.toHaveBeenCalled();
    });

    it("remove keeps a link the user cannot see", async () => {
      const data = [item, { type: "orders", id: "o2" }];
      await as("actor", () => service.removeFromRelationshipFromDTO({ id: "t1", relationship: "orders", data }));
      expect(repo.removeFromRelationship).toHaveBeenCalledWith({ id: "t1", relationship: "orders", itemIds: ["o1"] });
    });

    it("a removal that ends the saver's access answers { data: null }", async () => {
      after = { visible: null, stored: task(["o2"]) };
      await expect(
        as("actor", () => service.removeFromRelationshipFromDTO({ id: "t1", relationship: "orders", data: [item] })),
      ).resolves.toEqual({ data: null });
      expect(repo.removeFromRelationship).toHaveBeenCalledWith({ id: "t1", relationship: "orders", itemIds: ["o1"] });
    });
  });

  it("isTaskVisible asks the repository as the current user", async () => {
    repo.isVisible.mockResolvedValueOnce(false);
    await expect(service.isTaskVisible({ taskId: "t1" })).resolves.toBe(false);
    expect(repo.isVisible).toHaveBeenCalledWith({ taskId: "t1" });
  });

  it("isTaskVisibleTo reads as that user with their own roles", async () => {
    const seen: Record<string, unknown> = {};
    security.loadRoles.mockImplementation(async () => {
      seen.rolesBeforeLoad = cls.get("rbacRoles");
      cls.set("rbacRoles", ["role-of-u2"]);
    });
    repo.isVisible.mockImplementation(async () => {
      for (const key of ["userId", "companyId", "isAutomatedJob", "rbacRoles", "rbacSystem"]) seen[key] = cls.get(key);
      return true;
    });
    await as("actor", async () => {
      cls.set("isAutomatedJob", true);
      cls.set("rbacSystem", true);
      cls.set("rbacRoles", ["role-of-actor"]);
      await expect(service.isTaskVisibleTo({ taskId: "t1", userId: "u2" })).resolves.toBe(true);
      // the caller's own context is untouched
      expect(cls.get("userId")).toBe("actor");
      expect(cls.get("isAutomatedJob")).toBe(true);
      expect(cls.get("rbacRoles")).toEqual(["role-of-actor"]);
    });
    expect(seen).toEqual({
      rolesBeforeLoad: undefined,
      userId: "u2",
      companyId: "c1",
      isAutomatedJob: false,
      rbacRoles: ["role-of-u2"],
      rbacSystem: undefined,
    });
  });
});
