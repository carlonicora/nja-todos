import {
  type AuthenticatedRequest,
  CacheInvalidate,
  type CacheInvalidateElement,
  CacheService,
  createCrudHandlers,
  JwtAuthGuard,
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
  Post,
  Put,
  Query,
  Req,
  Res,
  Type,
  UseGuards,
} from "@nestjs/common";
import type { FastifyReply } from "fastify";
import { decorateClass, decorateMethod } from "../../common/decorate";
import { TodosModuleConfig, TodosRouteKind } from "../../config/todos.config";
import { taskMeta } from "../../task/entities/task.meta";
import { TaskCommentPostDTO } from "../dtos/taskcomment.post.dto";
import { TaskCommentPutDTO } from "../dtos/taskcomment.put.dto";
import { taskCommentMeta } from "../entities/taskcomment.meta";
import { TaskCommentService } from "../services/taskcomment.service";

/** Method name → route kind. */
export const TASK_COMMENT_ROUTE_KINDS: Record<string, TodosRouteKind> = {
  findByTask: "list",
  create: "create",
  update: "update",
  delete: "delete",
};

/**
 * The task a new comment belongs to, for `@CacheInvalidate`'s `elements`: the task's cached
 * documents (its comment list) change when a comment is added.
 */
export function commentTaskElement(context: {
  request: { body?: { data?: { relationships?: { task?: { data?: { id?: string } } } } } };
}): CacheInvalidateElement[] {
  const taskId = context.request.body?.data?.relationships?.task?.data?.id;
  return taskId ? [{ type: taskMeta.endpoint, id: taskId }] : [];
}

/**
 * The task of the route's comment, for `@CacheInvalidate`'s `elements` on PUT and DELETE: the
 * task's cached documents (its comment list) change when a comment is edited or deleted. Read
 * before the write too, so a deleted comment's task is still found.
 */
export async function commentRouteTaskElement(context: {
  controller: { taskCommentService: Pick<TaskCommentService, "findTaskElement"> };
  request: { params?: Record<string, string> };
}): Promise<CacheInvalidateElement[]> {
  const commentId = context.request.params?.taskCommentId;
  if (!commentId) return [];
  return context.controller.taskCommentService.findTaskElement({ commentId });
}

/**
 * Builds the task comment controller for one configuration, with the app's decorators.
 * Built inside `TodosModule.forRoot`, never at import time.
 */
export function buildTaskCommentController(config: TodosModuleConfig): Type<unknown> {
  @UseGuards(JwtAuthGuard)
  @Controller()
  class TaskCommentController {
    private readonly crud = createCrudHandlers(() => this.taskCommentService);

    constructor(
      readonly taskCommentService: TaskCommentService,
      readonly cacheService: CacheService,
    ) {}

    // GET /tasks/:taskId/taskcomments
    @Get(`${taskMeta.endpoint}/:taskId/${taskCommentMeta.endpoint}`)
    async findByTask(
      @Res() reply: FastifyReply,
      @Param("taskId") taskId: string,
      @Query() query: any,
      @Query("fetchAll") fetchAll?: boolean,
    ) {
      reply.send(await this.taskCommentService.findByTask({ taskId, query, fetchAll }));
    }

    // POST /taskcomments (the task is at data.relationships.task.data.id)
    @Post(taskCommentMeta.endpoint)
    @CacheInvalidate(taskCommentMeta, undefined, { elements: commentTaskElement })
    async create(@Req() req: AuthenticatedRequest, @Res() reply: FastifyReply, @Body() body: TaskCommentPostDTO) {
      return this.crud.create(reply, body);
    }

    // PUT /taskcomments/:taskCommentId
    @Put(`${taskCommentMeta.endpoint}/:taskCommentId`)
    @ValidateId("taskCommentId")
    @CacheInvalidate(taskCommentMeta, "taskCommentId", { elements: commentRouteTaskElement })
    async update(
      @Req() req: AuthenticatedRequest,
      @Res() reply: FastifyReply,
      @Param("taskCommentId") taskCommentId: string,
      @Body() body: TaskCommentPutDTO,
    ) {
      return this.crud.update(reply, body);
    }

    // DELETE /taskcomments/:taskCommentId
    @Delete(`${taskCommentMeta.endpoint}/:taskCommentId`)
    @HttpCode(HttpStatus.NO_CONTENT)
    @CacheInvalidate(taskCommentMeta, "taskCommentId", { elements: commentRouteTaskElement })
    async delete(
      @Req() req: AuthenticatedRequest,
      @Res() reply: FastifyReply,
      @Param("taskCommentId") taskCommentId: string,
    ) {
      return this.crud.delete(reply, taskCommentId);
    }
  }

  const routes = config.decorators?.comment?.routes;
  for (const [method, kind] of Object.entries(TASK_COMMENT_ROUTE_KINDS)) {
    decorateMethod(TaskCommentController, method, routes?.[kind] ?? []);
  }

  return decorateClass(TaskCommentController, config.decorators?.comment?.controller ?? []);
}
