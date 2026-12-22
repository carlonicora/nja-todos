import {
  AbstractService,
  EntityDescriptor,
  JsonApiDTOData,
  JsonApiListDocument,
  JsonApiPaginator,
  JsonApiService,
  JsonApiSingleDocument,
  RbacPermissionService,
  RelationshipDef,
} from "@carlonicora/nestjs-neo4jsonapi";
import { InjectQueue } from "@nestjs/bullmq";
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { EventEmitter2 } from "@nestjs/event-emitter";
import { Queue } from "bullmq";
import { ClsService } from "nestjs-cls";
import { TodosEvent } from "../../../shared/todos.events";
import { TODOS_MODULE_IDS } from "../../../shared/todos.module.ids";
import { TASK_COMMENT_DESCRIPTOR } from "../../config/todos.config";
import type { TodosCommentEventPayload } from "../../events/todos.event.payloads";
import { TODOS_QUEUE, todosJobId, TodosJobName, type TodosNotificationJobData } from "../../notifications/todos.queue";
import type { Task } from "../../task/entities/task";
import { taskMeta } from "../../task/entities/task.meta";
import { TaskRepository } from "../../task/repositories/task.repository";
import type { TaskComment } from "../entities/taskcomment";
import { TaskCommentRepository } from "../repositories/taskcomment.repository";

/** Neo4j's error code for a broken uniqueness constraint (an existing id). */
const CONSTRAINT_VALIDATION_FAILED = "Neo.ClientError.Schema.ConstraintValidationFailed";

/**
 * Task comments. Every route's method first asks for Read on Task (403), then loads the comment's
 * task with TaskRepository.findTask, which applies the task read rule: a task the user cannot see
 * (or a missing one, or one of another company) answers 404 before anything is written. Only the
 * author changes or deletes a comment.
 */
@Injectable()
export class TaskCommentService extends AbstractService<TaskComment, Record<string, RelationshipDef>> {
  constructor(
    jsonApiService: JsonApiService,
    private readonly taskCommentRepository: TaskCommentRepository,
    private readonly taskRepository: TaskRepository,
    @InjectQueue(TODOS_QUEUE) private readonly queue: Queue,
    protected readonly clsService: ClsService,
    private readonly eventEmitter: EventEmitter2,
    @Inject(TASK_COMMENT_DESCRIPTOR)
    protected readonly descriptor: EntityDescriptor<TaskComment, Record<string, RelationshipDef>>,
    private readonly rbac: RbacPermissionService,
  ) {
    super(jsonApiService, taskCommentRepository, clsService, descriptor.model);
  }

  async findByTask(params: { taskId: string; query: any; fetchAll?: boolean }): Promise<JsonApiListDocument> {
    await this.assertMayReadTasks();
    await this.requireVisibleTask(params.taskId);
    const paginator: JsonApiPaginator = new JsonApiPaginator(params.query);
    const rows = await this.taskCommentRepository.findByTask({
      taskId: params.taskId,
      fetchAll: params.fetchAll,
      cursor: paginator.generateCursor(),
    });
    return this.jsonApiService.buildList(this.descriptor.model, rows, paginator);
  }

  async createFromDTO(params: { data: JsonApiDTOData }): Promise<JsonApiSingleDocument> {
    await this.assertMayReadTasks();
    const relationship = params.data.relationships?.task?.data;
    const taskId = Array.isArray(relationship) ? undefined : relationship?.id;
    const task = await this.requireVisibleTask(taskId);

    const repoParams = this.mapDTOToParams(params.data, "create");
    try {
      await this.taskCommentRepository.create(repoParams);
    } catch (error) {
      if ((error as { code?: string })?.code === CONSTRAINT_VALIDATION_FAILED)
        throw new ConflictException("A comment with this id already exists");
      throw error;
    }

    const comment = await this.requireComment(repoParams.id);
    await this.enqueueCommented({ taskId: task.id, commentId: comment.id });
    this.emit(TodosEvent.CommentCreated, { comment, taskId: task.id, changes: [] });
    return this.jsonApiService.buildSingle(this.descriptor.model, comment);
  }

  /** PUT taskcomments/:id (through createCrudHandlers): the author edits the text. */
  async putFromDTO(params: { data: JsonApiDTOData }): Promise<JsonApiSingleDocument> {
    return this.updateContent(params.data);
  }

  /** The same edit under the inherited PATCH name, so it cannot skip the author check. */
  async patchFromDTO(params: { data: JsonApiDTOData }): Promise<JsonApiSingleDocument> {
    return this.updateContent(params.data);
  }

  async delete(params: { id: string }): Promise<void> {
    await this.assertMayReadTasks();
    const { comment, task } = await this.requireOwnComment(params.id);
    await this.taskCommentRepository.delete({ id: comment.id });
    this.emit(TodosEvent.CommentDeleted, { comment, taskId: task.id, changes: [] });
  }

  /**
   * One comment, after its task's read rule (a hidden task answers 404). No route calls it, but
   * it stays: without it the inherited AbstractService.findById (company filter only, no task
   * read rule) would be the public method of this exported service, and the inherited
   * create/put/patch/addToRelationshipFromDTO read their result back through this.findById.
   */
  async findById(params: { id: string }): Promise<JsonApiSingleDocument> {
    await this.assertMayReadTasks();
    const comment = await this.requireComment(params.id);
    await this.requireVisibleTask(comment.task?.id);
    return this.jsonApiService.buildSingle(this.descriptor.model, comment);
  }

  /**
   * The task a comment belongs to, as a cache element (`@CacheInvalidate`'s `elements` on the
   * comment PUT and DELETE routes): the task's cached comment list changes with the write.
   * [] when the comment is gone.
   */
  async findTaskElement(params: { commentId: string }): Promise<Array<{ type: string; id: string }>> {
    const taskId = (await this.taskCommentRepository.findComment({ id: params.commentId }))?.task?.id;
    return taskId ? [{ type: taskMeta.endpoint, id: taskId }] : [];
  }

  /** Comments are listed only through their task, which applies the read rule. */
  async find(): Promise<JsonApiListDocument> {
    throw new BadRequestException("Comments are listed through their task");
  }

  /** The inherited relationship list: only `task`, routed through findByTask (read rule). */
  async findByRelated(params: {
    relationship: string;
    id: string | string[];
    query: any;
    fetchAll?: boolean;
  }): Promise<JsonApiListDocument> {
    if (params.relationship !== "task" || typeof params.id !== "string")
      throw new BadRequestException("Comments are listed through their task");
    return this.findByTask({ taskId: params.id, query: params.query, fetchAll: params.fetchAll });
  }

  private async updateContent(data: JsonApiDTOData): Promise<JsonApiSingleDocument> {
    await this.assertMayReadTasks();
    const { comment, task } = await this.requireOwnComment(data.id);
    // The task link is immutable: it may be sent (PUT must send it) only with the comment's own task.
    const sent = data.relationships?.task?.data;
    if (sent !== undefined && (Array.isArray(sent) || sent?.id !== task.id))
      throw new BadRequestException("A comment cannot move to another task");
    await this.taskCommentRepository.patch({ id: comment.id, content: data.attributes?.content });
    const updated = await this.requireComment(comment.id);
    this.emit(TodosEvent.CommentUpdated, {
      comment: updated,
      previous: comment,
      taskId: task.id,
      changes: comment.content === updated.content ? [] : ["content"],
    });
    return this.jsonApiService.buildSingle(this.descriptor.model, updated);
  }

  /**
   * 403 unless the caller holds Read on Task. The comment routes are gated on the TaskComment module
   * only, so without this a user with no access to tasks could reach their comments. An automated job
   * has no permissions to ask for; without a user the repository's read rule already refuses.
   */
  private async assertMayReadTasks(): Promise<void> {
    if (this.clsService.get("isAutomatedJob")) return;
    const userId = this.clsService.get<string | undefined>("userId");
    if (!userId) return;
    if (!(await this.rbac.can({ userId, moduleId: TODOS_MODULE_IDS.Task, action: "read" })))
      throw new ForbiddenException("Reading tasks is not allowed");
  }

  private async requireVisibleTask(taskId: string | undefined): Promise<Task> {
    const task = taskId ? await this.taskRepository.findTask({ taskId }) : null;
    if (!task) throw new NotFoundException("Task not found");
    return task;
  }

  private async requireComment(id: string): Promise<TaskComment> {
    const comment = await this.taskCommentRepository.findComment({ id });
    if (!comment) throw new NotFoundException("Comment not found");
    return comment;
  }

  /** The comment (404), its visible task (404) and the caller as its author (403). */
  private async requireOwnComment(id: string): Promise<{ comment: TaskComment; task: Task }> {
    const comment = await this.requireComment(id);
    const task = await this.requireVisibleTask(comment.task?.id);
    if (!comment.owner?.id || comment.owner.id !== this.clsService.get("userId"))
      throw new ForbiddenException("Only the author can change this comment");
    return { comment, task };
  }

  private emit(event: string, payload: Omit<TodosCommentEventPayload, "actorId" | "companyId">): void {
    const full: TodosCommentEventPayload = {
      comment: payload.comment,
      ...(payload.previous ? { previous: payload.previous } : {}),
      taskId: payload.taskId,
      actorId: this.clsService.get("userId"),
      companyId: this.clsService.get("companyId"),
      changes: payload.changes,
    };
    this.eventEmitter.emit(event, full);
  }

  private async enqueueCommented(params: { taskId: string; commentId: string }): Promise<void> {
    const job: TodosNotificationJobData = {
      taskId: params.taskId,
      actorId: this.clsService.get("userId"),
      companyId: this.clsService.get("companyId"),
      commentId: params.commentId,
    };
    // The request's language, so the processor can set it in CLS.
    const language = this.clsService.get("language");
    if (typeof language === "string" && language) job.language = language;
    await this.queue.add(TodosJobName.TaskCommentedOn, job, { jobId: todosJobId(TodosJobName.TaskCommentedOn) });
  }
}
