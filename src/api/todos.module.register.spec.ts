import {
  entityDescriptorRegistry,
  entityTenancyRegistry,
  GraphDescriptorRegistry,
  modelRegistry,
} from "@carlonicora/nestjs-neo4jsonapi";
import { SetMetadata } from "@nestjs/common";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TODOS_MODULE_IDS } from "../shared/todos.module.ids";
import { TodosModuleConfig } from "./config/todos.config";
import { buildTaskDescriptor } from "./task/entities/task";
import { TaskService } from "./task/services/task.service";
import { buildTaskCommentDescriptor } from "./taskcomment/entities/taskcomment";
import { TaskCommentService } from "./taskcomment/services/taskcomment.service";
import { TodosModule } from "./todos.module";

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

describe("TodosModule.onModuleInit", () => {
  beforeEach(() => {
    vi.spyOn(modelRegistry, "register").mockImplementation(() => undefined);
  });

  afterEach(() => {
    for (const label of ["Task", "TaskComment", "Project"]) entityTenancyRegistry.unregister(label);
    for (const type of ["tasks", "taskcomments"]) entityDescriptorRegistry.unregister(type);
    vi.clearAllMocks();
    vi.restoreAllMocks();
  });

  it("registers each catalogue descriptor with its own service", () => {
    const graph = { register: vi.fn() };
    const taskService = {};
    const commentService = {};
    const moduleRef = {
      get: (token: unknown) => {
        if (token === GraphDescriptorRegistry) return graph;
        if (token === TaskService) return taskService;
        if (token === TaskCommentService) return commentService;
        throw new Error(`unexpected token ${String(token)}`);
      },
    };
    const taskDescriptor = buildTaskDescriptor(config);
    const commentDescriptor = buildTaskCommentDescriptor(config);

    const module = new TodosModule(
      taskDescriptor,
      commentDescriptor,
      { ...config, catalogue: { task: "Tasks.", comment: "Comments." } } as any,
      moduleRef as any,
    );
    module.onModuleInit();

    expect(graph.register).toHaveBeenCalledWith({
      descriptor: taskDescriptor,
      moduleId: TODOS_MODULE_IDS.Task,
      service: taskService,
    });
    expect(graph.register).toHaveBeenCalledWith({
      descriptor: commentDescriptor,
      moduleId: TODOS_MODULE_IDS.TaskComment,
      service: commentService,
    });
  });
});
