import {
  AbstractService,
  EntityDescriptor,
  JsonApiDTOData,
  JsonApiListDocument,
  JsonApiPaginator,
  JsonApiService,
  JsonApiSingleDocument,
  RelationshipDef,
} from "@carlonicora/nestjs-neo4jsonapi";
import { InjectQueue } from "@nestjs/bullmq";
import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { EventEmitter2 } from "@nestjs/event-emitter";
import { Queue } from "bullmq";
import { ClsService } from "nestjs-cls";
import { TodosEvent } from "../../../shared/todos.events";
import { TASK_DESCRIPTOR, TODOS_CONFIG, type TodosModuleConfig } from "../../config/todos.config";
import type { TodosTaskEventPayload } from "../../events/todos.event.payloads";
import {
  TODOS_QUEUE,
  todosJobId,
  TodosJobName,
  type TodosJobNameValue,
  type TodosNotificationJobData,
} from "../../notifications/todos.queue";
import type { Task } from "../entities/task";
import { TaskRepository } from "../repositories/task.repository";

/**
 * `priority` is sortable by its rank, which the repository computes. It is accepted here by name
 * instead of a descriptor `sortable` flag, so the generic path can never sort it as text.
 */
const TASK_SORT_ALLOW: readonly string[] = ["priority"];

/** Neo4j's error code for a broken uniqueness constraint (an existing id). */
const CONSTRAINT_VALIDATION_FAILED = "Neo.ClientError.Schema.ConstraintValidationFailed";

/** The attributes whose change is announced as one TaskUpdated event. */
const ANNOUNCED_FIELDS = ["name", "content", "priority", "dueDate"] as const;

type TaskListQuery = {
  query: any;
  term?: string;
  fetchAll?: boolean;
  completedFilter?: string;
  filterPriority?: string[];
  sort?: string;
};

/** The ids a stored link holds: an object, an array of objects, or nothing. */
const idsOf = (value: unknown): string[] => {
  if (!value) return [];
  const items = Array.isArray(value) ? value : [value];
  return items.map((item: any) => (typeof item === "string" ? item : item?.id)).filter(Boolean);
};

const sameIds = (a: string[], b: string[]): boolean => [...a].sort().join("|") === [...b].sort().join("|");

/**
 * The list filters: the explicit ones, else the request's query string (the handler factory's
 * findAll hands the service only `query`). `filterPriority` arrives comma-separated.
 */
const listFilters = (params: TaskListQuery): { completedFilter?: string; filterPriority?: string[] } => {
  const completedFilter = params.completedFilter ?? params.query?.completedFilter;
  const rawPriority = params.filterPriority ?? params.query?.filterPriority;
  const filterPriority =
    typeof rawPriority === "string" ? rawPriority.split(",").filter(Boolean) : (rawPriority as string[] | undefined);
  return {
    ...(typeof completedFilter === "string" ? { completedFilter } : {}),
    ...(filterPriority?.length ? { filterPriority } : {}),
  };
};

/** null and undefined both mean "no value". */
const sameValue = (a: unknown, b: unknown): boolean => (a ?? null) === (b ?? null);

/**
 * Tasks. Every read and write loads the task with TaskRepository.findTask, which applies the read
 * rule, so a task the user cannot see answers 404 before anything is written. After each write the
 * service compares the task before and after, emits the TodosEvent of each change and adds the
 * notification jobs (task_assigned, task_completed) to the package queue.
 */
@Injectable()
export class TaskService extends AbstractService<Task, Record<string, RelationshipDef>> {
  constructor(
    jsonApiService: JsonApiService,
    private readonly taskRepository: TaskRepository,
    @InjectQueue(TODOS_QUEUE) private readonly queue: Queue,
    protected readonly clsService: ClsService,
    private readonly eventEmitter: EventEmitter2,
    @Inject(TASK_DESCRIPTOR) protected readonly descriptor: EntityDescriptor<Task, Record<string, RelationshipDef>>,
    @Inject(TODOS_CONFIG) private readonly config: TodosModuleConfig,
  ) {
    super(jsonApiService, taskRepository, clsService, descriptor.model);
  }

  /** GET tasks. Reached through createCrudHandlers' findAll, so the filters may come in `query`. */
  async find(params: TaskListQuery): Promise<JsonApiListDocument> {
    const orderByFields = this.parseSort(params.sort, TASK_SORT_ALLOW);
    const paginator: JsonApiPaginator = new JsonApiPaginator(params.query);
    return this.jsonApiService.buildList(
      this.descriptor.model,
      await this.taskRepository.findFiltered({
        fetchAll: params.fetchAll,
        ...listFilters(params),
        term: params.term,
        orderByFields,
        cursor: paginator.generateCursor(),
      }),
      paginator,
    );
  }

  async findByLinked(params: TaskListQuery & { key: string; relatedId: string }): Promise<JsonApiListDocument> {
    const orderByFields = this.parseSort(params.sort, TASK_SORT_ALLOW);
    const paginator: JsonApiPaginator = new JsonApiPaginator(params.query);
    return this.jsonApiService.buildList(
      this.descriptor.model,
      await this.taskRepository.findByLinked({
        key: params.key,
        relatedId: params.relatedId,
        fetchAll: params.fetchAll,
        filterPriority: params.filterPriority,
        completedFilter: params.completedFilter,
        term: params.term,
        orderByFields,
        cursor: paginator.generateCursor(),
      }),
      paginator,
    );
  }

  async findByUser(params: TaskListQuery & { userId: string; creator?: boolean }): Promise<JsonApiListDocument> {
    const orderByFields = this.parseSort(params.sort, TASK_SORT_ALLOW);
    const paginator: JsonApiPaginator = new JsonApiPaginator(params.query);
    return this.jsonApiService.buildList(
      this.descriptor.model,
      await this.taskRepository.findByUser({
        userId: params.userId,
        creator: params.creator,
        fetchAll: params.fetchAll,
        filterPriority: params.filterPriority,
        completedFilter: params.completedFilter,
        term: params.term,
        orderByFields,
        cursor: paginator.generateCursor(),
      }),
      paginator,
    );
  }

  /**
   * The inherited relationship list, routed through the package's own lists so it applies the
   * read rule: a configured relationship goes to findByLinked, owner / assignee to findByUser.
   */
  async findByRelated(params: {
    relationship: string;
    id: string | string[];
    query: any;
    term?: string;
    fetchAll?: boolean;
    sort?: string;
    completedFilter?: string;
    filterPriority?: string[];
  }): Promise<JsonApiListDocument> {
    if (typeof params.id !== "string") throw new BadRequestException("Tasks are listed for one related record");
    const list = {
      query: params.query,
      term: params.term,
      fetchAll: params.fetchAll,
      sort: params.sort,
      ...listFilters(params),
    };
    if (params.relationship === "owner" || params.relationship === "assignee")
      return this.findByUser({ ...list, userId: params.id, creator: params.relationship === "owner" });
    if (!this.config.relationships.some((entry) => entry.key === params.relationship))
      throw new BadRequestException("Unknown task relationship");
    return this.findByLinked({ ...list, key: params.relationship, relatedId: params.id });
  }

  async findTask(params: { taskId: string }): Promise<JsonApiSingleDocument> {
    return this.jsonApiService.buildSingle(this.descriptor.model, await this.requireTask(params.taskId));
  }

  /**
   * The task entity (not a document), after the read rule; null when it is missing or hidden.
   * For code that works on the record itself, such as the notification processor.
   */
  async findTaskEntity(params: { taskId: string }): Promise<Task | null> {
    return (await this.taskRepository.findTask({ taskId: params.taskId })) ?? null;
  }

  /** GET tasks/:taskId through createCrudHandlers: the read rule applies (a hidden task is a 404). */
  async findById(params: { id: string }): Promise<JsonApiSingleDocument> {
    return this.findTask({ taskId: params.id });
  }

  async createFromDTO(params: { data: JsonApiDTOData }): Promise<JsonApiSingleDocument> {
    const repoParams = this.mapDTOToParams(params.data, "create");
    try {
      await this.taskRepository.create(repoParams);
    } catch (error) {
      if ((error as { code?: string })?.code === CONSTRAINT_VALIDATION_FAILED)
        throw new ConflictException("A task with this id already exists");
      throw error;
    }

    const next = await this.requireTask(repoParams.id);
    this.emit(TodosEvent.TaskCreated, { task: next, changes: [] });
    // An assignee set on create is an assignee change too ("by any route"); its job is queued below.
    if (next.assignee?.id) this.emit(TodosEvent.TaskAssigneeChanged, { task: next, changes: ["assignee"] });

    const assigneeId: string | undefined = repoParams.assignee;
    if (assigneeId && assigneeId !== this.actorId())
      await this.enqueue(TodosJobName.TaskAssigned, { taskId: next.id, recipientId: assigneeId });

    return this.jsonApiService.buildSingle(this.descriptor.model, next);
  }

  /**
   * PUT writes every field but `completed` with the stored value; a different `completed` then
   * goes through the guarded transition (completeOnce), so it is announced once. An immutable
   * link may be sent only with its stored value; the write never touches it.
   */
  async putFromDTO(params: { data: JsonApiDTOData }): Promise<JsonApiSingleDocument> {
    const previous = await this.requireTask(params.data.id);
    this.assertImmutableLinksUnchanged(previous, params.data);
    const repoParams = this.mapDTOToParams(params.data, "put");
    const completed: unknown = repoParams.completed;
    repoParams.completed = !!previous.completed;
    await this.taskRepository.put(repoParams);
    const completion = typeof completed === "boolean" ? await this.completeOnce(previous, completed) : undefined;
    return this.afterWrite(previous, completion);
  }

  /** PATCH: a `completed` change goes through the guarded transition, the rest through patch. */
  async patchFromDTO(params: { data: JsonApiDTOData }): Promise<JsonApiSingleDocument> {
    const previous = await this.requireTask(params.data.id);
    const { completed, ...repoParams } = this.mapDTOToPatchParams(params.data);
    if (Object.keys(repoParams).length > 1) await this.taskRepository.patch(repoParams);
    const completion = typeof completed === "boolean" ? await this.completeOnce(previous, completed) : undefined;
    return this.afterWrite(previous, completion);
  }

  /**
   * Replaces the task's writable links. An immutable link may be sent only with its stored
   * value (the form sends every link); a readOnly link is never read from the request.
   */
  async patchLinksFromDTO(params: { data: JsonApiDTOData }): Promise<JsonApiSingleDocument> {
    const previous = await this.requireTask(params.data.id);

    this.assertImmutableLinksUnchanged(previous, params.data);

    const links: Record<string, string[]> = {};
    for (const entry of this.config.relationships) {
      if (entry.readOnly || entry.immutable) continue;
      const relationship = params.data.relationships?.[entry.dtoKey ?? entry.key];
      const sent = relationship === undefined ? undefined : idsOf(relationship.data);

      // The DTO leaves every link optional; a required changeable one must still be sent.
      if (entry.required && sent === undefined) throw new BadRequestException(`${entry.key} is required`);
      links[entry.key] = sent ?? [];
    }

    if (Object.keys(links).length === 0) return this.jsonApiService.buildSingle(this.descriptor.model, previous);

    await this.taskRepository.replaceLinks({ taskId: previous.id, links });
    return this.afterWrite(previous);
  }

  /**
   * Guarded completion: the repository changes the value only when it differs from the stored
   * one, under the node's write lock, and reports whether it did. Only the request that changed
   * it announces the change, so two simultaneous "complete" requests notify once.
   */
  async setCompleted(params: { taskId: string; completed: boolean }): Promise<JsonApiSingleDocument> {
    if (typeof params.completed !== "boolean") throw new BadRequestException("completed must be true or false");

    const previous = await this.requireTask(params.taskId);
    if (!!previous.completed === params.completed)
      return this.jsonApiService.buildSingle(this.descriptor.model, previous);

    const completion = await this.completeOnce(previous, params.completed);
    if (completion === undefined) {
      // A simultaneous request won: it announces the change, this one stays silent.
      return this.jsonApiService.buildSingle(this.descriptor.model, await this.requireTask(previous.id));
    }
    return this.afterWrite(previous, completion);
  }

  /**
   * The guarded completion write: the repository changes the value under the node's write lock
   * only when it differs from the stored one. Returns the value this call set, or undefined when
   * nothing changed here (already that value, or a simultaneous request changed it first).
   */
  private async completeOnce(previous: Task, completed: boolean): Promise<boolean | undefined> {
    if (!!previous.completed === completed) return undefined;
    const changed = await this.taskRepository.setCompleted({ taskId: previous.id, completed });
    return changed ? completed : undefined;
  }

  async setAssignee(params: { taskId: string; assigneeId: string }): Promise<JsonApiSingleDocument> {
    const previous = await this.requireTask(params.taskId);
    if (previous.assignee?.id === params.assigneeId)
      return this.jsonApiService.buildSingle(this.descriptor.model, previous);

    await this.taskRepository.setAssignee({ taskId: previous.id, assigneeId: params.assigneeId });
    return this.afterWrite(previous);
  }

  async clearAssignee(params: { taskId: string }): Promise<JsonApiSingleDocument> {
    const previous = await this.requireTask(params.taskId);
    if (!previous.assignee?.id) return this.jsonApiService.buildSingle(this.descriptor.model, previous);

    await this.taskRepository.clearAssignee({ taskId: previous.id });
    return this.afterWrite(previous);
  }

  async deleteTask(params: { taskId: string }): Promise<void> {
    const previous = await this.requireTask(params.taskId);
    await this.taskRepository.deleteWithComments({ taskId: previous.id });
    this.emit(TodosEvent.TaskDeleted, { task: previous, changes: [] });
  }

  /** DELETE tasks/:taskId through createCrudHandlers: deletes the comments too and announces it. */
  async delete(params: { id: string }): Promise<void> {
    return this.deleteTask({ taskId: params.id });
  }

  /** How app code sets a read-only link (never accepted from a request). */
  async setReadOnlyLink(params: { taskId: string; key: string; ids: string[] }): Promise<JsonApiSingleDocument> {
    const entry = this.config.relationships.find((candidate) => candidate.key === params.key);
    if (!entry?.readOnly) throw new BadRequestException(`${params.key} is not a read-only link`);

    const previous = await this.requireTask(params.taskId);
    await this.taskRepository.setReadOnlyLink({ taskId: previous.id, key: params.key, ids: params.ids });
    return this.afterWrite(previous);
  }

  /** The records the task links to through the configured relationships; [] when the task is gone. */
  async findLinkedElements(params: { taskId: string }): Promise<Array<{ type: string; id: string }>> {
    const task = await this.taskRepository.findTask({ taskId: params.taskId });
    if (!task) return [];
    return this.config.relationships.flatMap((entry) =>
      idsOf(task[entry.key]).map((id) => ({ type: entry.model.endpoint, id })),
    );
  }

  /** Refuses a request that sends an immutable link with a value other than the stored one. */
  private assertImmutableLinksUnchanged(previous: Task, data: JsonApiDTOData): void {
    for (const entry of this.config.relationships) {
      if (!entry.immutable) continue;
      const relationship = data.relationships?.[entry.dtoKey ?? entry.key];
      if (relationship === undefined) continue;
      if (!sameIds(idsOf(relationship.data), idsOf(previous[entry.key])))
        throw new BadRequestException(`${entry.key} cannot be changed`);
    }
  }

  private async requireTask(taskId: string): Promise<Task> {
    const task = await this.taskRepository.findTask({ taskId });
    if (!task) throw new NotFoundException("Task not found");
    return task;
  }

  /**
   * Reads the task after a write, announces what changed and returns the document. `completion`
   * is the value this request's guarded transition set (completeOnce); only then is a completion
   * or reopening announced, so a change made by a simultaneous request is never announced twice.
   */
  private async afterWrite(previous: Task, completion?: boolean): Promise<JsonApiSingleDocument> {
    const next = await this.requireTask(previous.id);
    await this.emitChanges({ previous, next, completion });
    return this.jsonApiService.buildSingle(this.descriptor.model, next);
  }

  private async emitChanges(params: { previous: Task; next: Task; completion?: boolean }): Promise<void> {
    const { previous, next, completion } = params;

    const changedFields = ANNOUNCED_FIELDS.filter((field) => !sameValue(previous[field], next[field]));
    if (changedFields.length > 0)
      this.emit(TodosEvent.TaskUpdated, { task: next, previous, changes: [...changedFields] });

    if (completion === true) {
      this.emit(TodosEvent.TaskCompleted, { task: next, previous, changes: ["completed"] });
      await this.enqueue(TodosJobName.TaskCompleted, { taskId: next.id });
    } else if (completion === false) {
      this.emit(TodosEvent.TaskReopened, { task: next, previous, changes: ["completed"] });
    }

    const previousAssignee = previous.assignee?.id;
    const nextAssignee = next.assignee?.id;
    if (previousAssignee !== nextAssignee) {
      this.emit(TodosEvent.TaskAssigneeChanged, { task: next, previous, changes: ["assignee"] });
      if (nextAssignee && nextAssignee !== this.actorId())
        await this.enqueue(TodosJobName.TaskAssigned, { taskId: next.id, recipientId: nextAssignee });
    }

    const changedLinks = this.config.relationships
      .filter((entry) => !sameIds(idsOf(previous[entry.key]), idsOf(next[entry.key])))
      .map((entry) => entry.key);
    if (changedLinks.length > 0)
      this.emit(TodosEvent.TaskLinksChanged, { task: next, previous, changes: changedLinks });
  }

  private emit(event: string, payload: Omit<TodosTaskEventPayload, "actorId" | "companyId">): void {
    const full: TodosTaskEventPayload = {
      task: payload.task,
      ...(payload.previous ? { previous: payload.previous } : {}),
      actorId: this.actorId(),
      companyId: this.clsService.get("companyId"),
      changes: payload.changes,
    };
    this.eventEmitter.emit(event, full);
  }

  private async enqueue(
    name: TodosJobNameValue,
    data: Omit<TodosNotificationJobData, "actorId" | "companyId">,
  ): Promise<void> {
    const job: TodosNotificationJobData = {
      taskId: data.taskId,
      actorId: this.actorId(),
      companyId: this.clsService.get("companyId"),
      ...(data.recipientId ? { recipientId: data.recipientId } : {}),
      ...(data.commentId ? { commentId: data.commentId } : {}),
      ...this.language(),
    };
    await this.queue.add(name, job, { jobId: todosJobId(name) });
  }

  /** The request's language, carried into the job so the processor can set it in CLS. */
  private language(): { language?: string } {
    const language = this.clsService.get("language");
    return typeof language === "string" && language ? { language } : {};
  }

  private actorId(): string {
    return this.clsService.get("userId");
  }
}
