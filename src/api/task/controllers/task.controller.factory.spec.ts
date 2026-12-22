import "reflect-metadata";
import { describe, expect, it, vi } from "vitest";
import {
  buildTaskCommentController,
  commentRouteTaskElement,
  commentTaskElement,
} from "../../taskcomment/controllers/taskcomment.controller.factory";
import { TaskCommentPostDTO } from "../../taskcomment/dtos/taskcomment.post.dto";
import { TaskCommentPutDTO } from "../../taskcomment/dtos/taskcomment.put.dto";
import type { TodosModuleConfig } from "../../config/todos.config";
import { buildTaskDtos } from "../dtos/task.dtos";
import { buildTaskController, parseQueryFlag, taskLinkedElements } from "./task.controller.factory";

const projectMeta = { type: "projects", endpoint: "projects", nodeName: "project", labelName: "Project" };
const config: TodosModuleConfig = {
  taskPath: () => "/x",
  relationships: [
    { key: "project", model: projectMeta, relationship: "PART_OF", direction: "out", cardinality: "one" },
  ],
};

describe("taskLinkedElements", () => {
  const controller = { taskService: { findLinkedElements: vi.fn(async () => [{ type: "projects", id: "p1" }]) } };

  it("reads the links of the route's task", async () => {
    await expect(taskLinkedElements({ controller, request: { params: { taskId: "t1" } } })).resolves.toEqual([
      { type: "projects", id: "p1" },
    ]);
    expect(controller.taskService.findLinkedElements).toHaveBeenLastCalledWith({ taskId: "t1" });
  });

  it("reads the body id on create (no route param)", async () => {
    await taskLinkedElements({ controller, request: { params: {}, body: { data: { id: "t2" } } } });
    expect(controller.taskService.findLinkedElements).toHaveBeenLastCalledWith({ taskId: "t2" });
  });

  it("is empty with no task id", async () => {
    controller.taskService.findLinkedElements.mockClear();
    await expect(taskLinkedElements({ controller, request: { params: {} } })).resolves.toEqual([]);
    expect(controller.taskService.findLinkedElements).not.toHaveBeenCalled();
  });
});

describe("parseQueryFlag", () => {
  it('is true only for "true" or true', () => {
    expect(parseQueryFlag("true")).toBe(true);
    expect(parseQueryFlag(true)).toBe(true);
    expect(parseQueryFlag("false")).toBe(false);
    expect(parseQueryFlag("")).toBe(false);
    expect(parseQueryFlag(undefined)).toBe(false);
  });
});

describe("GET users/:userId/tasks", () => {
  it("?creator=false lists the assigned tasks, ?creator=true the created ones", async () => {
    const TaskController = buildTaskController(config, buildTaskDtos(config)) as any;
    const service = { findByUser: vi.fn(async () => "list") };
    const controller = new TaskController(service, undefined, undefined);
    const reply = { send: vi.fn() };

    await controller.findByUser(reply, "u1", {}, undefined, undefined, undefined, undefined, undefined, "false");
    expect(service.findByUser).toHaveBeenLastCalledWith(expect.objectContaining({ userId: "u1", creator: false }));
    await controller.findByUser(reply, "u1", {}, undefined, undefined, undefined, undefined, undefined, "true");
    expect(service.findByUser).toHaveBeenLastCalledWith(expect.objectContaining({ userId: "u1", creator: true }));
    await controller.findByUser(reply, "u1", {});
    expect(service.findByUser).toHaveBeenLastCalledWith(expect.objectContaining({ userId: "u1", creator: false }));
  });
});

describe("GET <linked endpoint>/:id/tasks", () => {
  it("mounts no list route for a grantOnly link", () => {
    const logMeta = { type: "logs", endpoint: "logs", nodeName: "log", labelName: "Log" };
    const withGrant: TodosModuleConfig = {
      ...config,
      relationships: [
        ...config.relationships,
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
    const TaskController = buildTaskController(withGrant, buildTaskDtos(withGrant)) as any;
    const paths = Object.getOwnPropertyNames(TaskController.prototype)
      .map((name) => Reflect.getMetadata("path", TaskController.prototype[name]))
      .filter(Boolean);
    expect(paths).toContain("projects/:projectId/tasks");
    expect(paths.filter((path: string) => path.startsWith("logs/"))).toEqual([]);
  });
});

describe("GET tasks/:taskId", () => {
  it("logs a read audit entry for the route's task", async () => {
    const TaskController = buildTaskController(config, buildTaskDtos(config)) as any;
    const service = { findById: vi.fn(async () => "one") };
    const auditService = { logRead: vi.fn(async () => undefined) };
    const controller = new TaskController(service, undefined, auditService);

    await controller.findOne({ params: { taskId: "t1" } }, { send: vi.fn() }, "t1");
    await vi.waitFor(() => expect(auditService.logRead).toHaveBeenCalledWith({ entityType: "Task", entityId: "t1" }));
  });
});

describe("commentTaskElement", () => {
  it("names the task of the new comment", () => {
    expect(
      commentTaskElement({ request: { body: { data: { relationships: { task: { data: { id: "t1" } } } } } } }),
    ).toEqual([{ type: "tasks", id: "t1" }]);
    expect(commentTaskElement({ request: {} })).toEqual([]);
  });
});

describe("commentRouteTaskElement", () => {
  it("names the task of the route's comment, or nothing", async () => {
    const taskCommentService = { findTaskElement: vi.fn(async () => [{ type: "tasks", id: "t1" }]) };
    expect(
      await commentRouteTaskElement({
        controller: { taskCommentService },
        request: { params: { taskCommentId: "k1" } },
      }),
    ).toEqual([{ type: "tasks", id: "t1" }]);
    expect(taskCommentService.findTaskElement).toHaveBeenCalledWith({ commentId: "k1" });
    expect(await commentRouteTaskElement({ controller: { taskCommentService }, request: { params: {} } })).toEqual([]);
  });
});

describe("the write handlers' body type is the built DTO (the ValidationPipe validates against it)", () => {
  const paramType = (cls: any, method: string, index: number) =>
    Reflect.getMetadata("design:paramtypes", cls.prototype, method)?.[index];

  it("task write handlers", () => {
    const dtos = buildTaskDtos(config);
    const TaskController = buildTaskController(config, dtos) as any;
    for (const [method, dto] of [
      ["create", dtos.TaskPostDTO],
      ["update", dtos.TaskPutDTO],
      ["patch", dtos.TaskPatchDTO],
      ["patchRelationships", dtos.TaskRelationshipsPatchDTO],
      ["toggleComplete", dtos.TaskPatchDTO],
    ] as const) {
      expect(paramType(TaskController, method, 2), method).toBe(dto);
    }
  });

  it("comment write handlers", () => {
    const TaskCommentController = buildTaskCommentController(config) as any;
    expect(paramType(TaskCommentController, "create", 2)).toBe(TaskCommentPostDTO);
    expect(paramType(TaskCommentController, "update", 3)).toBe(TaskCommentPutDTO);
  });
});

describe("comment writes invalidate the comment's task", () => {
  const build = () => {
    const TaskCommentController = buildTaskCommentController(config) as any;
    const service = {
      restrictWrites: vi.fn(async (data: any) => data),
      createFromDTO: vi.fn(async () => "created"),
      putFromDTO: vi.fn(async () => "put"),
      delete: vi.fn(async () => undefined),
      // the comment is found before the write; a deleted one is gone after it
      findTaskElement: vi
        .fn()
        .mockResolvedValueOnce([{ type: "tasks", id: "t1" }])
        .mockResolvedValue([]),
    };
    const cache = {
      invalidateByType: vi.fn(async () => undefined),
      invalidateByElement: vi.fn(async () => undefined),
      invalidateByElements: vi.fn(async () => undefined),
    };
    return { controller: new TaskCommentController(service, cache), service, cache };
  };
  const req = { params: { taskCommentId: "k1" } };
  const body = { data: { type: "taskcomments", id: "k1" } };

  it("PUT", async () => {
    const { controller, cache } = build();
    await controller.update(req, { send: vi.fn() }, "k1", body);
    expect(cache.invalidateByElement).toHaveBeenCalledWith("taskcomments", "k1");
    expect(cache.invalidateByElements).toHaveBeenCalledWith([{ type: "tasks", id: "t1" }]);
  });

  it("DELETE", async () => {
    const { controller, cache } = build();
    await controller.delete(req, { send: vi.fn() }, "k1");
    expect(cache.invalidateByElement).toHaveBeenCalledWith("taskcomments", "k1");
    expect(cache.invalidateByElements).toHaveBeenCalledWith([{ type: "tasks", id: "t1" }]);
  });
});

describe("the standard routes go through createCrudHandlers", () => {
  const reply = () => ({ send: vi.fn() });

  it("task routes call the service's CRUD methods and send their document", async () => {
    const TaskController = buildTaskController(config, buildTaskDtos(config)) as any;
    const service = {
      find: vi.fn(async () => "list"),
      findById: vi.fn(async () => "one"),
      restrictWrites: vi.fn(async (data: any) => data),
      createFromDTO: vi.fn(async () => "created"),
      putFromDTO: vi.fn(async () => "put"),
      patchFromDTO: vi.fn(async () => "patched"),
      delete: vi.fn(async () => undefined),
      findLinkedElements: vi.fn(async () => []),
    };
    const controller = new TaskController(service, undefined, undefined);
    const req = { params: { taskId: "t1" } };
    const body = { data: { type: "tasks", id: "t1" } };

    let r = reply();
    await controller.findAll(r, { completedFilter: "all" }, "x", true, "-priority");
    expect(service.find).toHaveBeenCalledWith(
      expect.objectContaining({ query: { completedFilter: "all" }, term: "x", fetchAll: true, sort: "-priority" }),
    );
    expect(r.send).toHaveBeenCalledWith("list");

    r = reply();
    await controller.findOne(req, r, "t1");
    expect(service.findById).toHaveBeenCalledWith({ id: "t1" });
    expect(r.send).toHaveBeenCalledWith("one");

    for (const [method, call, sent] of [
      ["create", service.createFromDTO, "created"],
      ["update", service.putFromDTO, "put"],
      ["patch", service.patchFromDTO, "patched"],
    ] as const) {
      r = reply();
      await controller[method](req, r, body);
      expect(call).toHaveBeenCalledWith(expect.objectContaining({ data: body.data }));
      expect(r.send).toHaveBeenCalledWith(sent);
    }

    r = reply();
    await controller.delete(req, r, "t1");
    expect(service.delete).toHaveBeenCalledWith({ id: "t1" });
    expect(r.send).toHaveBeenCalledWith();
  });

  it("comment routes call the service's CRUD methods", async () => {
    const TaskCommentController = buildTaskCommentController(config) as any;
    const service = {
      restrictWrites: vi.fn(async (data: any) => data),
      createFromDTO: vi.fn(async () => "created"),
      putFromDTO: vi.fn(async () => "put"),
      delete: vi.fn(async () => undefined),
    };
    const controller = new TaskCommentController(service, undefined);
    const req = { params: { taskCommentId: "k1" } };
    const body = { data: { type: "taskcomments", id: "k1" } };

    let r = reply();
    await controller.create(req, r, body);
    expect(service.createFromDTO).toHaveBeenCalledWith(expect.objectContaining({ data: body.data }));
    r = reply();
    await controller.update(req, r, "k1", body);
    expect(service.putFromDTO).toHaveBeenCalledWith(expect.objectContaining({ data: body.data }));
    expect(r.send).toHaveBeenCalledWith("put");
    r = reply();
    await controller.delete(req, r, "k1");
    expect(service.delete).toHaveBeenCalledWith({ id: "k1" });
  });
});
