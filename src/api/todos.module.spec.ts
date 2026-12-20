import {
  AuditService,
  CacheService,
  entityDescriptorRegistry,
  entityTenancyRegistry,
  JwtAuthGuard,
  UserModule,
} from "@carlonicora/nestjs-neo4jsonapi";
import { RequestMethod, SetMetadata } from "@nestjs/common";
import { GUARDS_METADATA, HTTP_CODE_METADATA, METHOD_METADATA, PATH_METADATA } from "@nestjs/common/constants";
import { Test } from "@nestjs/testing";
import { plainToInstance } from "class-transformer";
import { validate } from "class-validator";
import * as fs from "fs";
import * as path from "path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TASK_COMMENT_DESCRIPTOR, TASK_DESCRIPTOR, TODOS_CONFIG, TodosModuleConfig } from "./config/todos.config";
import { TodosNotificationProcessor } from "./notifications/todos.notification.processor";
import { buildTaskDtos } from "./task/dtos/task.dtos";
import { TaskRepository } from "./task/repositories/task.repository";
import { TaskService } from "./task/services/task.service";
import { TaskCommentRepository } from "./taskcomment/repositories/taskcomment.repository";
import { TaskCommentService } from "./taskcomment/services/taskcomment.service";
import { TodosModule } from "./todos.module";

const hooks = vi.hoisted(() => ({ email: vi.fn(), i18n: vi.fn() }));
// The Proxy answers type-only names (an interface imported as a value for decorator metadata)
// with undefined instead of throwing; `then` stays undefined so the mock is not a thenable.
vi.mock(
  "@carlonicora/nestjs-neo4jsonapi",
  async (importOriginal) =>
    new Proxy(
      {
        ...(await importOriginal<object>()),
        registerEmailTemplateDirectory: hooks.email,
        registerI18nDirectory: hooks.i18n,
      },
      { has: () => true },
    ),
);

const projectMeta = { type: "projects", endpoint: "projects", nodeName: "project", labelName: "Project" };
const marker = (key: string, value: string) => SetMetadata(key, value);
const config: TodosModuleConfig = {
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
  ],
  taskPath: (task) => `/projects/${(task.project as { id: string }).id}/tasks?task=${task.id}`,
  decorators: {
    task: {
      controller: [marker("test:controller", "task")],
      routes: {
        create: [marker("test:kind", "create")],
        readOne: [marker("test:kind", "readOne")],
        list: [marker("test:kind", "list")],
        update: [marker("test:kind", "update")],
        delete: [marker("test:kind", "delete")],
      },
      relatedList: { project: [marker("test:related", "project")] },
    },
    comment: {
      controller: [marker("test:controller", "comment")],
      routes: {
        create: [marker("test:kind", "create")],
        list: [marker("test:kind", "list")],
        update: [marker("test:kind", "update")],
        delete: [marker("test:kind", "delete")],
      },
    },
  },
};

const P = "8f3c1b8e-6a1d-4b8a-9c2e-1f0a2b3c4d5e";
const ok = () => ({
  data: {
    type: "tasks",
    id: P,
    attributes: { name: "Print the handouts" } as Record<string, unknown>,
    relationships: { project: { data: { type: "projects", id: P } } } as Record<string, unknown>,
  },
});

const { GET, POST, PUT, PATCH, DELETE } = RequestMethod;

describe("TodosModule", () => {
  afterEach(() => {
    for (const label of ["Task", "TaskComment", "Project"]) entityTenancyRegistry.unregister(label);
    for (const type of ["tasks", "taskcomments"]) entityDescriptorRegistry.unregister(type);
    vi.clearAllMocks();
  });

  const build = () => {
    const dyn = TodosModule.forRoot(config);
    const [TaskController, TaskCommentController] = dyn.controllers as any[];
    return { dyn, TaskController, TaskCommentController };
  };

  it("builds two controllers and the providers", () => {
    const { dyn } = build();
    const providers = dyn.providers as any[];

    expect(dyn.controllers).toHaveLength(2);
    expect(providers).toContainEqual({ provide: TODOS_CONFIG, useValue: config });
    expect(providers.find((p) => p?.provide === TASK_DESCRIPTOR).useValue.model.type).toBe("tasks");
    expect(providers.find((p) => p?.provide === TASK_COMMENT_DESCRIPTOR).useValue.model.type).toBe("taskcomments");
    for (const cls of [TaskRepository, TaskService, TaskCommentRepository, TaskCommentService])
      expect(providers).toContain(cls);
    const worker = providers.find((p) => p?.provide === TodosNotificationProcessor);
    expect(typeof worker.useFactory).toBe("function");
    expect(dyn.global).toBe(true);
    for (const token of [TaskService, TaskCommentService, TODOS_CONFIG, TASK_DESCRIPTOR, TASK_COMMENT_DESCRIPTOR])
      expect(dyn.exports).toContain(token);
    // The repositories are never exported: they skip the read rule and the comment-author check.
    expect(dyn.exports).not.toContain(TaskRepository);
    expect(dyn.exports).not.toContain(TaskCommentRepository);
  });

  it("never imports the library UserModule; the app's user module comes through `imports`", () => {
    const { dyn } = build();
    expect(dyn.imports).not.toContain(UserModule);

    class AppUserModule {}
    const withApp = TodosModule.forRoot({ ...config, imports: [AppUserModule] });
    expect(withApp.imports).toContain(AppUserModule);
    expect(withApp.imports).not.toContain(UserModule);
  });

  it("registers the queue and the two hook folders", () => {
    const { dyn } = build();

    // BullMQ names its providers after the queue: BullQueue_nja-todos
    expect(JSON.stringify(dyn.imports)).toContain("BullQueue_nja-todos");
    expect(hooks.email).toHaveBeenCalledTimes(1);
    expect(hooks.i18n).toHaveBeenCalledTimes(1);
    const [emailDir] = hooks.email.mock.calls[0];
    const [i18nDir] = hooks.i18n.mock.calls[0];
    expect(emailDir.endsWith("/templates/email")).toBe(true);
    expect(i18nDir.endsWith("/i18n")).toBe(true);
    for (const dir of [emailDir, i18nDir]) {
      expect(path.isAbsolute(dir)).toBe(true);
      expect(fs.existsSync(dir)).toBe(true);
    }
  });

  it("generates every task route", () => {
    const { TaskController } = build();
    const proto = TaskController.prototype;
    const routes: Array<[string, RequestMethod, string, string]> = [
      ["findAll", GET, "tasks", "list"],
      ["findByUser", GET, "users/:userId/tasks", "list"],
      ["findBy_project", GET, "projects/:projectId/tasks", "list"],
      ["findOne", GET, "tasks/:taskId", "readOne"],
      ["create", POST, "tasks", "create"],
      ["update", PUT, "tasks/:taskId", "update"],
      ["patch", PATCH, "tasks/:taskId", "update"],
      ["patchRelationships", PATCH, "tasks/:taskId/relationships", "update"],
      ["toggleComplete", PATCH, "tasks/:taskId/toggle-complete", "update"],
      ["setAssignee", PATCH, "tasks/:taskId/assignee/:assigneeId", "update"],
      ["clearAssignee", DELETE, "tasks/:taskId/assignee", "update"],
      ["delete", DELETE, "tasks/:taskId", "delete"],
    ];
    for (const [name, method, route, kind] of routes) {
      expect(Reflect.getMetadata(PATH_METADATA, proto[name]), name).toBe(route);
      expect(Reflect.getMetadata(METHOD_METADATA, proto[name]), name).toBe(method);
      expect(Reflect.getMetadata("test:kind", proto[name]), name).toBe(kind);
    }
    expect(Reflect.getMetadata("test:related", proto.findBy_project)).toBe("project");
    expect(Reflect.getMetadata(HTTP_CODE_METADATA, proto.delete)).toBe(204);
  });

  it("generates every comment route", () => {
    const { TaskCommentController } = build();
    const proto = TaskCommentController.prototype;
    const routes: Array<[string, RequestMethod, string, string]> = [
      ["findByTask", GET, "tasks/:taskId/taskcomments", "list"],
      ["create", POST, "taskcomments", "create"],
      ["update", PUT, "taskcomments/:taskCommentId", "update"],
      ["delete", DELETE, "taskcomments/:taskCommentId", "delete"],
    ];
    for (const [name, method, route, kind] of routes) {
      expect(Reflect.getMetadata(PATH_METADATA, proto[name]), name).toBe(route);
      expect(Reflect.getMetadata(METHOD_METADATA, proto[name]), name).toBe(method);
      expect(Reflect.getMetadata("test:kind", proto[name]), name).toBe(kind);
    }
    expect(Reflect.getMetadata(HTTP_CODE_METADATA, proto.delete)).toBe(204);
  });

  it("guards both classes and attaches the app's class decorators", () => {
    const { TaskController, TaskCommentController } = build();

    expect(Reflect.getMetadata(GUARDS_METADATA, TaskController)).toContain(JwtAuthGuard);
    expect(Reflect.getMetadata(GUARDS_METADATA, TaskCommentController)).toContain(JwtAuthGuard);
    expect(Reflect.getMetadata("test:controller", TaskController)).toBe("task");
    expect(Reflect.getMetadata("test:controller", TaskCommentController)).toBe("comment");
  });

  const bodyType = (Controller: any, method: string) =>
    (Reflect.getMetadata("design:paramtypes", Controller.prototype, method) as Array<{ name: string }>)[2];

  it("types each body with its DTO class", () => {
    const { TaskController, TaskCommentController } = build();
    const dtos = buildTaskDtos(config);

    expect(bodyType(TaskController, "create").name).toBe(dtos.TaskPostDTO.name);
    expect(bodyType(TaskController, "update").name).toBe(dtos.TaskPutDTO.name);
    expect(bodyType(TaskController, "patch").name).toBe(dtos.TaskPatchDTO.name);
    expect(bodyType(TaskController, "toggleComplete").name).toBe(dtos.TaskPatchDTO.name);
    expect(bodyType(TaskController, "patchRelationships").name).toBe(dtos.TaskRelationshipsPatchDTO.name);
    expect(bodyType(TaskCommentController, "create").name).toBe("TaskCommentPostDTO");
    expect(Reflect.getMetadata("design:paramtypes", TaskCommentController.prototype, "update")[3].name).toBe(
      "TaskCommentPutDTO",
    );
  });

  const compile = async () => {
    const { dyn, TaskController } = build();
    const taskServiceMock = {
      restrictWrites: vi.fn(async (data: any) => data),
      patchFromDTO: vi.fn(async () => ({ data: { id: "t1" } })),
      findLinkedElements: vi.fn(async () => [{ type: "projects", id: "p1" }]),
      delete: vi.fn(async () => undefined),
    };
    const commentServiceMock = {};
    const cacheService = { invalidateByType: vi.fn(), invalidateByElements: vi.fn(), invalidateByElement: vi.fn() };
    const moduleRef = await Test.createTestingModule({
      controllers: dyn.controllers,
      providers: [
        { provide: TaskService, useValue: taskServiceMock },
        { provide: TaskCommentService, useValue: commentServiceMock },
        { provide: CacheService, useValue: cacheService },
        { provide: AuditService, useValue: { logRead: vi.fn() } },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({ canActivate: () => true })
      .compile();
    return { moduleRef, dyn, TaskController, taskServiceMock, cacheService };
  };

  it("compiles a testing module with the generated controllers", async () => {
    const { moduleRef, dyn } = await compile();

    expect(moduleRef.get(dyn.controllers[0])).toBeDefined();
    expect(moduleRef.get(dyn.controllers[1])).toBeDefined();
  });

  it("invalidates the task and each element linked before or after a write", async () => {
    const { moduleRef, TaskController, taskServiceMock, cacheService } = await compile();
    const controller = moduleRef.get<any>(TaskController);
    const req = { params: { taskId: "t1" } };
    const reply = { send: vi.fn() };
    const body = { data: { type: "tasks", id: "t1", attributes: { name: "New name" } } };

    // The write unlinks p1 and links p2: both lists change.
    taskServiceMock.findLinkedElements
      .mockResolvedValueOnce([{ type: "projects", id: "p1" }])
      .mockResolvedValueOnce([{ type: "projects", id: "p2" }]);
    await controller.patch(req, reply, body);

    expect(reply.send).toHaveBeenCalledWith({ data: { id: "t1" } });
    expect(cacheService.invalidateByElement).toHaveBeenCalledWith("tasks", "t1");
    expect(cacheService.invalidateByElements).toHaveBeenCalledWith([
      { type: "projects", id: "p1" },
      { type: "projects", id: "p2" },
    ]);

    vi.clearAllMocks();
    taskServiceMock.findLinkedElements
      .mockResolvedValueOnce([{ type: "projects", id: "p1" }])
      .mockResolvedValueOnce([]);
    await controller.delete(req, reply, "t1");

    expect(taskServiceMock.findLinkedElements.mock.invocationCallOrder[0]).toBeLessThan(
      taskServiceMock.delete.mock.invocationCallOrder[0],
    );
    expect(taskServiceMock.delete).toHaveBeenCalledWith({ id: "t1" });
    expect(reply.send).toHaveBeenCalledWith();
    expect(cacheService.invalidateByElement).toHaveBeenCalledWith("tasks", "t1");
    expect(cacheService.invalidateByElements).toHaveBeenCalledWith([{ type: "projects", id: "p1" }]);
  });

  it("validates and refuses the request bodies", async () => {
    const { TaskController, TaskCommentController } = build();
    const check = (Dto: any, body: unknown) => validate(plainToInstance(Dto, body) as object, { whitelist: true });
    const PostDTO = bodyType(TaskController, "create");
    const PatchDTO = bodyType(TaskController, "patch");
    const LinksDTO = bodyType(TaskController, "patchRelationships");
    const CommentPostDTO = bodyType(TaskCommentController, "create");
    const CommentPutDTO = Reflect.getMetadata("design:paramtypes", TaskCommentController.prototype, "update")[3];

    expect(await check(PostDTO, ok())).toHaveLength(0);
    const noProject = ok();
    delete noProject.data.relationships.project;
    expect((await check(PostDTO, noProject)).length).toBeGreaterThan(0);
    const urgent = ok();
    urgent.data.attributes.priority = "urgent";
    expect((await check(PostDTO, urgent)).length).toBeGreaterThan(0);
    const nulls = ok();
    nulls.data.attributes.priority = null;
    nulls.data.attributes.dueDate = null;
    expect(await check(PostDTO, nulls)).toHaveLength(0);
    const tomorrow = ok();
    tomorrow.data.attributes.dueDate = "tomorrow";
    expect((await check(PostDTO, tomorrow)).length).toBeGreaterThan(0);

    const patch = plainToInstance(PatchDTO as any, {
      data: {
        type: "tasks",
        id: P,
        attributes: { completed: true },
        relationships: { project: { data: { type: "projects", id: P } } },
      },
    }) as any;
    expect(await validate(patch, { whitelist: true })).toHaveLength(0);
    expect(patch.data.relationships).toBeUndefined();

    // PATCH relationships: every link optional (02-dtos.md); TaskService refuses a missing required changeable link.
    expect(await check(LinksDTO, { data: { type: "tasks", id: P, relationships: {} } })).toHaveLength(0);
    expect((await check(LinksDTO, { data: { type: "tasks", id: P } })).length).toBeGreaterThan(0);

    const comment = {
      data: {
        type: "taskcomments",
        id: P,
        attributes: { content: "Done" },
        relationships: { task: { data: { type: "tasks", id: P } } },
      },
    };
    expect(await check(CommentPostDTO, comment)).toHaveLength(0);
    expect((await check(CommentPostDTO, { data: { ...comment.data, relationships: {} } })).length).toBeGreaterThan(0);
    expect(
      (
        await check(CommentPostDTO, {
          data: { ...comment.data, relationships: { task: { data: { type: "projects", id: P } } } },
        })
      ).length,
    ).toBeGreaterThan(0);
    expect(
      (await check(CommentPutDTO, { data: { ...comment.data, attributes: { content: "" } } })).length,
    ).toBeGreaterThan(0);
    // PUT is the same as POST (02-dtos.md): the task relationship is required.
    expect(await check(CommentPutDTO, comment)).toHaveLength(0);
    expect((await check(CommentPutDTO, { data: { ...comment.data, relationships: {} } })).length).toBeGreaterThan(0);
    expect(
      (await check(CommentPutDTO, { data: { type: "taskcomments", id: P, attributes: { content: "Done" } } })).length,
    ).toBeGreaterThan(0);
  });

  it("refuses a configuration with a reserved key", () => {
    expect(() =>
      TodosModule.forRoot({ ...config, relationships: [{ ...config.relationships[0], key: "owner" }] }),
    ).toThrow(/reserved/);
  });
});
