export * from "../shared";

export { TodosModule } from "./todos.module";
export { TODOS_CONFIG, TASK_DESCRIPTOR, TASK_COMMENT_DESCRIPTOR } from "./config/todos.config";
export type {
  TodosModuleConfig,
  TodosRelationshipConfig,
  TodosControllerDecorators,
  TodosRouteKind,
} from "./config/todos.config";

export { taskMeta } from "./task/entities/task.meta";
export { taskCommentMeta } from "./taskcomment/entities/taskcomment.meta";
export { buildTaskDescriptor, type TodosDescriptorOptions } from "./task/entities/task";
export type { Task } from "./task/entities/task";
export { buildTaskCommentDescriptor } from "./taskcomment/entities/taskcomment";
export type { TaskComment } from "./taskcomment/entities/taskcomment";
export { buildTaskDtos } from "./task/dtos/task.dtos";
export type { TaskDtoClasses } from "./task/dtos/task.dtos";

export { TaskRepository } from "./task/repositories/task.repository";
export { TaskCommentRepository } from "./taskcomment/repositories/taskcomment.repository";
export { TaskService } from "./task/services/task.service";
export { TaskCommentService } from "./taskcomment/services/taskcomment.service";

export type { TodosTaskEventPayload, TodosCommentEventPayload } from "./events/todos.event.payloads";
export { TODOS_QUEUE, TodosJobName } from "./notifications/todos.queue";
export type { TodosNotificationJobData } from "./notifications/todos.queue";

export { todosModuleSeedQueries, TODOS_MODULE_SEED_QUERY } from "../seed/todos.module.seed";
export type { TodosSeedQuery } from "../seed/todos.module.seed";
