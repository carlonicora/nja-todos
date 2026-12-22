import {
  Audit,
  AuditService,
  type AuthenticatedRequest,
  CacheInvalidate,
  type CacheInvalidateElement,
  CacheService,
  createCrudHandlers,
  JwtAuthGuard,
  userMeta,
  ValidateId,
} from "@carlonicora/nestjs-neo4jsonapi";
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
  Res,
  Type,
  UseGuards,
} from "@nestjs/common";
import type { FastifyReply } from "fastify";
import {
  TASK_ASSIGNEE_PATH,
  TASK_RELATIONSHIPS_PATH,
  TASK_TOGGLE_COMPLETE_PATH,
} from "../../../shared/todos.endpoints";
import { decorateClass, decorateMethod, setParamType } from "../../common/decorate";
import { linkRelationships, TodosModuleConfig, TodosRouteKind } from "../../config/todos.config";
import { TaskDtoClasses } from "../dtos/task.dtos";
import { taskMeta } from "../entities/task.meta";
import { TaskService } from "../services/task.service";

/** Method name → route kind, for the fixed routes (the per-relationship lists are all `list`). */
export const TASK_ROUTE_KINDS: Record<string, TodosRouteKind> = {
  findAll: "list",
  findByUser: "list",
  findOne: "readOne",
  create: "create",
  update: "update",
  patch: "update",
  patchRelationships: "update",
  toggleComplete: "update",
  setAssignee: "update",
  clearAssignee: "update",
  delete: "delete",
};

/** Position of `@Body()` in the write handlers below. */
const BODY_INDEX = 2;

/**
 * The records a task links to, for `@CacheInvalidate`'s `elements`: their related task lists
 * change with the write. The decorator reads them before and after the write and invalidates
 * both, so a record the write unlinks is invalidated too. The task id is the route's `taskId`,
 * or the body's id on create.
 */
export async function taskLinkedElements(context: {
  controller: { taskService: Pick<TaskService, "findLinkedElements"> };
  request: { params?: Record<string, string>; body?: { data?: { id?: string } } };
}): Promise<CacheInvalidateElement[]> {
  const taskId = context.request.params?.taskId ?? context.request.body?.data?.id;
  if (!taskId) return [];
  return context.controller.taskService.findLinkedElements({ taskId });
}

const LINKED = { elements: taskLinkedElements };

/**
 * A boolean query flag. The query string carries text, so `?creator=false` arrives as the
 * string "false" (truthy); only "true" (or a real `true`) turns the flag on.
 */
export function parseQueryFlag(value: unknown): boolean {
  return value === true || value === "true";
}

/**
 * Builds the task controller for one configuration: the fixed routes, one
 * `GET <linked endpoint>/:<key>Id/tasks` list per configured relationship (not the ones that only
 * grant access), and the app's
 * decorators. Built inside `TodosModule.forRoot`, never at import time.
 */
export function buildTaskController(config: TodosModuleConfig, dtos: TaskDtoClasses): Type<unknown> {
  @UseGuards(JwtAuthGuard)
  @Controller()
  class TaskController {
    private readonly crud = createCrudHandlers(() => this.taskService);

    constructor(
      readonly taskService: TaskService,
      readonly cacheService: CacheService,
      readonly auditService: AuditService,
    ) {}

    // GET /tasks (completedFilter and filterPriority travel in `query`; TaskService.find reads them)
    @Get(taskMeta.endpoint)
    async findAll(
      @Res() reply: FastifyReply,
      @Query() query: any,
      @Query("search") search?: string,
      @Query("fetchAll") fetchAll?: boolean,
      @Query("sort") sort?: string,
    ) {
      return this.crud.findAll(reply, { query, search, fetchAll, sort });
    }

    // GET /users/:userId/tasks
    @Get(`${userMeta.endpoint}/:userId/${taskMeta.endpoint}`)
    async findByUser(
      @Res() reply: FastifyReply,
      @Param("userId") userId: string,
      @Query() query: any,
      @Query("search") search?: string,
      @Query("fetchAll") fetchAll?: boolean,
      @Query("completedFilter") completedFilter?: string,
      @Query("filterPriority") filterPriority?: string,
      @Query("sort") sort?: string,
      @Query("creator") creator?: string,
    ) {
      const response = await this.taskService.findByUser({
        userId,
        creator: parseQueryFlag(creator),
        query,
        term: search,
        fetchAll,
        completedFilter,
        filterPriority: filterPriority?.split(","),
        sort,
      });
      reply.send(response);
    }

    // GET /tasks/:taskId
    @Get(`${taskMeta.endpoint}/:taskId`)
    @Audit(taskMeta, "taskId")
    async findOne(@Req() req: AuthenticatedRequest, @Res() reply: FastifyReply, @Param("taskId") taskId: string) {
      return this.crud.findById(reply, taskId);
    }

    // POST /tasks
    @Post(taskMeta.endpoint)
    @CacheInvalidate(taskMeta, undefined, LINKED)
    async create(@Req() req: AuthenticatedRequest, @Res() reply: FastifyReply, @Body() body: any) {
      return this.crud.create(reply, body);
    }

    // PUT /tasks/:taskId
    @Put(`${taskMeta.endpoint}/:taskId`)
    @ValidateId("taskId")
    @CacheInvalidate(taskMeta, "taskId", LINKED)
    async update(@Req() req: AuthenticatedRequest, @Res() reply: FastifyReply, @Body() body: any) {
      return this.crud.update(reply, body);
    }

    // PATCH /tasks/:taskId
    @Patch(`${taskMeta.endpoint}/:taskId`)
    @ValidateId("taskId")
    @CacheInvalidate(taskMeta, "taskId", LINKED)
    async patch(@Req() req: AuthenticatedRequest, @Res() reply: FastifyReply, @Body() body: any) {
      return this.crud.patch(reply, body);
    }

    // PATCH /tasks/:taskId/relationships
    @Patch(`${taskMeta.endpoint}/:taskId/${TASK_RELATIONSHIPS_PATH}`)
    @ValidateId("taskId")
    @CacheInvalidate(taskMeta, "taskId", LINKED)
    async patchRelationships(@Req() req: AuthenticatedRequest, @Res() reply: FastifyReply, @Body() body: any) {
      reply.send(await this.taskService.patchLinksFromDTO({ data: body.data }));
    }

    // PATCH /tasks/:taskId/toggle-complete
    @Patch(`${taskMeta.endpoint}/:taskId/${TASK_TOGGLE_COMPLETE_PATH}`)
    @ValidateId("taskId")
    @CacheInvalidate(taskMeta, "taskId", LINKED)
    async toggleComplete(@Req() req: AuthenticatedRequest, @Res() reply: FastifyReply, @Body() body: any) {
      const taskId = body.data.id;
      reply.send(await this.taskService.setCompleted({ taskId, completed: body.data.attributes?.completed }));
    }

    // PATCH /tasks/:taskId/assignee/:assigneeId
    @Patch(`${taskMeta.endpoint}/:taskId/${TASK_ASSIGNEE_PATH}/:assigneeId`)
    @CacheInvalidate(taskMeta, "taskId", LINKED)
    async setAssignee(
      @Req() req: AuthenticatedRequest,
      @Res() reply: FastifyReply,
      @Param("taskId") taskId: string,
      @Param("assigneeId") assigneeId: string,
    ) {
      reply.send(await this.taskService.setAssignee({ taskId, assigneeId }));
    }

    // DELETE /tasks/:taskId/assignee
    @Delete(`${taskMeta.endpoint}/:taskId/${TASK_ASSIGNEE_PATH}`)
    @CacheInvalidate(taskMeta, "taskId", LINKED)
    async clearAssignee(@Req() req: AuthenticatedRequest, @Res() reply: FastifyReply, @Param("taskId") taskId: string) {
      reply.send(await this.taskService.clearAssignee({ taskId }));
    }

    // DELETE /tasks/:taskId (TaskService.delete removes the comments too; the links are read before)
    @Delete(`${taskMeta.endpoint}/:taskId`)
    @HttpCode(HttpStatus.NO_CONTENT)
    @CacheInvalidate(taskMeta, "taskId", LINKED)
    async delete(@Req() req: AuthenticatedRequest, @Res() reply: FastifyReply, @Param("taskId") taskId: string) {
      return this.crud.delete(reply, taskId);
    }
  }

  setParamType(TaskController, "create", BODY_INDEX, dtos.TaskPostDTO);
  setParamType(TaskController, "update", BODY_INDEX, dtos.TaskPutDTO);
  setParamType(TaskController, "patch", BODY_INDEX, dtos.TaskPatchDTO);
  setParamType(TaskController, "toggleComplete", BODY_INDEX, dtos.TaskPatchDTO);
  setParamType(TaskController, "patchRelationships", BODY_INDEX, dtos.TaskRelationshipsPatchDTO);

  const proto = TaskController.prototype as unknown as Record<string, unknown>;

  // One list route per configured relationship: GET <linked endpoint>/:<key>Id/tasks
  const relatedNames: Array<{ name: string; key: string }> = [];
  for (const entry of linkRelationships(config)) {
    const name = `findBy_${entry.key}`;
    Object.defineProperty(proto, name, {
      value: async function (
        this: TaskController,
        reply: FastifyReply,
        relatedId: string,
        query: any,
        search?: string,
        fetchAll?: boolean,
        completedFilter?: string,
        filterPriority?: string,
        sort?: string,
      ) {
        reply.send(
          await this.taskService.findByLinked({
            key: entry.key,
            relatedId,
            query,
            term: search,
            fetchAll,
            completedFilter,
            filterPriority: filterPriority?.split(","),
            sort,
          }),
        );
      },
      writable: true,
      configurable: true,
      enumerable: false,
    });
    const params: ParameterDecorator[] = [
      Res(),
      Param(`${entry.key}Id`),
      Query(),
      Query("search"),
      Query("fetchAll"),
      Query("completedFilter"),
      Query("filterPriority"),
      Query("sort"),
    ];
    params.forEach((decorator, index) => decorator(TaskController.prototype, name, index));
    Reflect.defineMetadata(
      "design:paramtypes",
      [Object, String, Object, String, Boolean, String, String, String],
      TaskController.prototype,
      name,
    );
    decorateMethod(TaskController, name, [Get(`${entry.model.endpoint}/:${entry.key}Id/${taskMeta.endpoint}`)]);
    relatedNames.push({ name, key: entry.key });
  }

  // The app's route decorators, by route kind.
  const routes = config.decorators?.task?.routes;
  for (const [method, kind] of Object.entries(TASK_ROUTE_KINDS)) {
    decorateMethod(TaskController, method, routes?.[kind] ?? []);
  }
  for (const { name, key } of relatedNames) {
    decorateMethod(TaskController, name, [
      ...(routes?.list ?? []),
      ...(config.decorators?.task?.relatedList?.[key] ?? []),
    ]);
  }

  return decorateClass(TaskController, config.decorators?.task?.controller ?? []);
}
