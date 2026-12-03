import {
  AuditModule,
  createWorkerProvider,
  GraphDescriptorRegistry,
  GraphModule,
  modelRegistry,
  NotificationModule,
  PushModule,
  registerEmailTemplateDirectory,
  registerI18nDirectory,
} from "@carlonicora/nestjs-neo4jsonapi";
import type { EntityDescriptor, RelationshipDef } from "@carlonicora/nestjs-neo4jsonapi";
import { BullModule } from "@nestjs/bullmq";
import { DynamicModule, Inject, Module, OnModuleInit } from "@nestjs/common";
import { ModuleRef } from "@nestjs/core";
import * as path from "path";
import { TODOS_MODULE_IDS } from "../shared/todos.module.ids";
import { TASK_COMMENT_DESCRIPTOR, TASK_DESCRIPTOR, TODOS_CONFIG, TodosModuleConfig } from "./config/todos.config";
import { TodosNotificationProcessor } from "./notifications/todos.notification.processor";
import { TODOS_QUEUE, TODOS_QUEUE_OPTIONS } from "./notifications/todos.queue";
import { buildTaskController } from "./task/controllers/task.controller.factory";
import { buildTaskDtos } from "./task/dtos/task.dtos";
import { buildTaskDescriptor, Task } from "./task/entities/task";
import { TaskRepository } from "./task/repositories/task.repository";
import { TaskService } from "./task/services/task.service";
import { buildTaskCommentController } from "./taskcomment/controllers/taskcomment.controller.factory";
import { buildTaskCommentDescriptor, TaskComment } from "./taskcomment/entities/taskcomment";
import { TaskCommentRepository } from "./taskcomment/repositories/taskcomment.repository";
import { TaskCommentService } from "./taskcomment/services/taskcomment.service";

/**
 * Tasks and task comments, configured per app. Descriptors, DTO classes and controller classes
 * are built here, in `forRoot`, never at import time.
 */
@Module({})
export class TodosModule implements OnModuleInit {
  constructor(
    @Inject(TASK_DESCRIPTOR) private readonly taskDescriptor: EntityDescriptor<Task, Record<string, RelationshipDef>>,
    @Inject(TASK_COMMENT_DESCRIPTOR)
    private readonly commentDescriptor: EntityDescriptor<TaskComment, Record<string, RelationshipDef>>,
    @Inject(TODOS_CONFIG) private readonly config: TodosModuleConfig,
    private readonly moduleRef: ModuleRef,
  ) {}

  static forRoot(config: TodosModuleConfig): DynamicModule {
    const taskDescriptor = buildTaskDescriptor(config); // validates the configuration
    const commentDescriptor = buildTaskCommentDescriptor(config);
    const dtos = buildTaskDtos(config);

    // `__dirname` is src/api under vitest and dist/api after tsc: `../../` is the package root in both.
    registerEmailTemplateDirectory(path.resolve(__dirname, "../../templates/email"));
    registerI18nDirectory(path.resolve(__dirname, "../../i18n"));

    return {
      module: TodosModule,
      global: true, // any app module can inject TaskService (README: setting a read-only link from app code)
      controllers: [buildTaskController(config, dtos), buildTaskCommentController(config)],
      providers: [
        { provide: TODOS_CONFIG, useValue: config },
        { provide: TASK_DESCRIPTOR, useValue: taskDescriptor },
        { provide: TASK_COMMENT_DESCRIPTOR, useValue: commentDescriptor },
        taskDescriptor.model.serialiser,
        commentDescriptor.model.serialiser,
        TaskRepository,
        TaskCommentRepository,
        TaskService,
        TaskCommentService,
        createWorkerProvider(TodosNotificationProcessor),
      ],
      imports: [
        BullModule.registerQueue({ name: TODOS_QUEUE, ...TODOS_QUEUE_OPTIONS }),
        AuditModule,
        NotificationModule,
        PushModule,
        // No library UserModule here: an app that replaces it with an extended user module
        // would mount the library user controller twice. The app passes the module that
        // exports UserService (the library's UserModule or its own) in `config.imports`.
        ...(config.catalogue ? [GraphModule] : []),
        ...(config.imports ?? []),
      ],
      exports: [
        TaskService,
        TaskCommentService,
        // The repositories stay private: app code goes through the services, which apply the
        // task read rule and the comment-author check.
        TODOS_CONFIG,
        TASK_DESCRIPTOR,
        TASK_COMMENT_DESCRIPTOR,
      ],
    };
  }

  onModuleInit(): void {
    modelRegistry.register(this.taskDescriptor.model);
    modelRegistry.register(this.commentDescriptor.model);
    if (this.config.catalogue) {
      // Resolved here, never in the constructor (moduleRef.get there returns Nest's placeholder).
      const graph = this.moduleRef.get(GraphDescriptorRegistry, { strict: false });
      const taskService = this.moduleRef.get(TaskService, { strict: false });
      const commentService = this.moduleRef.get(TaskCommentService, { strict: false });
      graph.register({ descriptor: this.taskDescriptor, moduleId: TODOS_MODULE_IDS.Task, service: taskService });
      graph.register({
        descriptor: this.commentDescriptor,
        moduleId: TODOS_MODULE_IDS.TaskComment,
        service: commentService,
      });
    }
  }
}
