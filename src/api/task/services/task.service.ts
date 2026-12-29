import {
  AbstractService,
  EntityDescriptor,
  JsonApiDTOData,
  JsonApiListDocument,
  JsonApiPaginator,
  JsonApiService,
  JsonApiSingleDocument,
  RBAC_ROLES_CLS_KEY,
  RBAC_SYSTEM_CLS_KEY,
  RbacPermissionService,
  RelationshipDef,
  SecurityService,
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
import { isoInstant } from "../../common/iso-instant";
import {
  linkRelationships,
  TASK_DESCRIPTOR,
  TODOS_CONFIG,
  type TodosModuleConfig,
  type TodosRelationshipConfig,
} from "../../config/todos.config";
import type { TodosTaskEventPayload } from "../../events/todos.event.payloads";
import {
  TODOS_QUEUE,
  todosJobId,
  TodosJobName,
  type TodosJobNameValue,
  type TodosNotificationJobData,
} from "../../notifications/todos.queue";
import type { Task } from "../entities/task";
import { TaskRepository, type TaskWindow } from "../repositories/task.repository";

/**
 * `priority` is sortable by its rank, which the repository computes. It is accepted here by name
 * instead of a descriptor `sortable` flag, so the generic path can never sort it as text.
 */
const TASK_SORT_ALLOW: readonly string[] = ["priority"];

/** Neo4j's error code for a broken uniqueness constraint (an existing id). */
const CONSTRAINT_VALIDATION_FAILED = "Neo.ClientError.Schema.ConstraintValidationFailed";

/** The attributes whose change is announced as one TaskUpdated event. */
const ANNOUNCED_FIELDS = ["name", "content", "priority", "dueDate", "startsAt", "endsAt"] as const;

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

const isCalendarDate = (value: unknown): value is string => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
};

/** A link the user may send whose records are filtered by the reader's own access. */
const isWritableRecordLink = (entry: TodosRelationshipConfig): boolean =>
  entry.access === "record" && !entry.readOnly && !entry.immutable;

/** null and undefined both mean "no value"; two Date objects for one instant are the same value. */
const comparable = (value: unknown): unknown => (value instanceof Date ? value.getTime() : (value ?? null));
const sameValue = (a: unknown, b: unknown): boolean => comparable(a) === comparable(b);

/** Both set or both absent, and the end strictly after the start (spec §4). null and undefined mean absent. */
function assertSlot(slot: { startsAt?: unknown; endsAt?: unknown }): void {
  const hasStart = (slot.startsAt ?? null) !== null;
  const hasEnd = (slot.endsAt ?? null) !== null;
  if (hasStart !== hasEnd) throw new BadRequestException("A task needs both a start and an end, or neither");
  // Written as a negation, so a value that cannot be compared (NaN) is refused and never stored unchecked.
  if (hasStart && !(isoInstant(slot.endsAt) > isoInstant(slot.startsAt)))
    throw new BadRequestException("The end must be after the start");
}

const TIMELINE_OFF = "Start, end and date window need the timeline option of nja-todos, which is off in this app";

/**
 * Tasks. Every read and write loads the task with TaskRepository.findTask, which applies the read
 * rule, so a task the user cannot see answers 404 before anything is written. After each write the
 * service compares the task before and after, emits the TodosEvent of each change and adds the
 * notification jobs (task_assigned, task_completed) to the package queue.
 *
 * A task is read in two forms: `visible` (only the links the user may see) and `stored` (every
 * link). `stored` serves comparing, keeping hidden links and the internal events; it is never
 * serialised, so a hidden link never reaches a client.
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
    private readonly securityService: SecurityService,
    private readonly rbac: RbacPermissionService,
  ) {
    super(jsonApiService, taskRepository, clsService, descriptor.model);
  }

  /** The timeline's date window, from the request's query string: both `YYYY-MM-DD` or neither (spec §6). */
  private listWindow(params: TaskListQuery): TaskWindow {
    const windowFrom: unknown = params.query?.windowFrom;
    const windowTo: unknown = params.query?.windowTo;
    if (windowFrom === undefined && windowTo === undefined) return {};
    if (!this.config.timeline) throw new BadRequestException(TIMELINE_OFF);
    if (!isCalendarDate(windowFrom) || !isCalendarDate(windowTo) || windowTo < windowFrom)
      throw new BadRequestException("windowFrom and windowTo must both be dates, in order");
    return { windowFrom, windowTo };
  }

  /** Without the timeline a task has no slot. A sent one is refused: the descriptor would drop it, and the save would
   *  look as if it had been stored. */
  private assertSlotAllowed(data: JsonApiDTOData): void {
    if (this.config.timeline) return;
    if ((data.attributes?.startsAt ?? null) !== null || (data.attributes?.endsAt ?? null) !== null)
      throw new BadRequestException(TIMELINE_OFF);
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
        ...this.listWindow(params),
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
        ...this.listWindow(params),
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
        ...this.listWindow(params),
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
    if (!linkRelationships(this.config).some((entry) => entry.key === params.relationship))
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

  /** Whether the current user can see the task and holds Read on Tasks. */
  async isTaskVisible(params: { taskId: string }): Promise<boolean> {
    return this.taskRepository.isVisible({ taskId: params.taskId });
  }

  /**
   * Whether `userId` can see the task, evaluated as that user with their own roles in the current
   * company, not as the caller (the notification job runs as an automated job, which sees all).
   */
  async isTaskVisibleTo(params: { taskId: string; userId: string }): Promise<boolean> {
    return this.clsService.run({ ifNested: "inherit" }, async () => {
      this.clsService.set("isAutomatedJob", false);
      this.clsService.set("userId", params.userId);
      this.clsService.set(RBAC_ROLES_CLS_KEY, undefined);
      this.clsService.set(RBAC_SYSTEM_CLS_KEY, undefined);
      await this.securityService.loadRoles();
      return this.isTaskVisible({ taskId: params.taskId });
    });
  }

  /**
   * `content` is restricted to the Task module for reads only. The route already checks Create or
   * Update on Tasks, and the inherited stripping would silently drop the notes of a new task for a
   * user who may create but not update.
   */
  async restrictWrites(data: JsonApiDTOData): Promise<JsonApiDTOData> {
    return data;
  }

  async createFromDTO(params: { data: JsonApiDTOData }): Promise<JsonApiSingleDocument> {
    await this.assertMayReadTasks();
    this.assertSlotAllowed(params.data);
    const repoParams = this.mapDTOToParams(params.data, "create");
    assertSlot({ startsAt: repoParams.startsAt, endsAt: repoParams.endsAt });
    for (const entry of this.writableRecordLinks())
      repoParams[entry.key] = await this.resolveLinks({ key: entry.key, sent: idsOf(repoParams[entry.key]) });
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
   * link may be sent only with its stored value; the write never touches it. The links the user
   * cannot see are kept, also when the request leaves the link out.
   */
  async putFromDTO(params: { data: JsonApiDTOData }): Promise<JsonApiSingleDocument> {
    const { visible, stored: previous } = await this.loadForWrite(params.data.id);
    this.assertImmutableLinksUnchanged(previous, params.data);
    this.assertSlotAllowed(params.data);
    const repoParams = this.mapDTOToParams(params.data, "put");
    assertSlot({ startsAt: repoParams.startsAt, endsAt: repoParams.endsAt });
    // A full update clears the notes it does not send. The library keeps an absent (or undefined)
    // restricted field, because it takes it for one restrictWrites stripped.
    repoParams.content ??= null;
    for (const entry of this.writableRecordLinks())
      repoParams[entry.key] = await this.resolveLinks({
        key: entry.key,
        sent: idsOf(repoParams[entry.key]),
        visible,
        stored: previous,
      });
    const completed: unknown = repoParams.completed;
    repoParams.completed = !!previous.completed;
    await this.taskRepository.put(repoParams);
    const completion = typeof completed === "boolean" ? await this.completeOnce(previous, completed) : undefined;
    return this.afterWrite(previous, completion);
  }

  /**
   * PATCH: a `completed` change goes through the guarded transition, the rest through patch. A
   * link that is sent keeps the stored records the user cannot see.
   */
  async patchFromDTO(params: { data: JsonApiDTOData }): Promise<JsonApiSingleDocument> {
    const { visible, stored: previous } = await this.loadForWrite(params.data.id);
    const { completed, ...repoParams } = this.mapDTOToPatchParams(params.data);
    this.assertSlotAllowed(params.data);
    // The repository leaves an undefined value as stored, so it is checked as stored; null clears.
    assertSlot({
      startsAt: repoParams.startsAt === undefined ? previous.startsAt : repoParams.startsAt,
      endsAt: repoParams.endsAt === undefined ? previous.endsAt : repoParams.endsAt,
    });
    for (const entry of this.writableRecordLinks()) {
      if (!(entry.key in repoParams)) continue;
      repoParams[entry.key] = await this.resolveLinks({
        key: entry.key,
        sent: idsOf(repoParams[entry.key]),
        visible,
        stored: previous,
      });
    }
    if (Object.keys(repoParams).length > 1) await this.taskRepository.patch(repoParams);
    const completion = typeof completed === "boolean" ? await this.completeOnce(previous, completed) : undefined;
    return this.afterWrite(previous, completion);
  }

  /**
   * Replaces the task's writable links. An immutable link may be sent only with its stored
   * value (the form sends every link); a readOnly link is never read from the request. The
   * stored records the user cannot see are kept.
   */
  async patchLinksFromDTO(params: { data: JsonApiDTOData }): Promise<JsonApiSingleDocument> {
    const { visible, stored: previous } = await this.loadForWrite(params.data.id);

    this.assertImmutableLinksUnchanged(previous, params.data);

    const links: Record<string, string[]> = {};
    for (const entry of linkRelationships(this.config)) {
      if (entry.readOnly || entry.immutable) continue;
      const relationship = params.data.relationships?.[entry.dtoKey ?? entry.key];
      const sent = relationship === undefined ? undefined : idsOf(relationship.data);

      // The DTO leaves every link optional; a required changeable one must still be sent.
      if (entry.required && sent === undefined) throw new BadRequestException(`${entry.key} is required`);
      links[entry.key] = await this.resolveLinks({ key: entry.key, sent: sent ?? [], visible, stored: previous });
    }

    if (Object.keys(links).length === 0) return this.jsonApiService.buildSingle(this.descriptor.model, visible);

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

    const { visible, stored: previous } = await this.loadForWrite(params.taskId);
    if (!!previous.completed === params.completed)
      return this.jsonApiService.buildSingle(this.descriptor.model, visible);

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
    const { visible, stored: previous } = await this.loadForWrite(params.taskId);
    if (previous.assignee?.id === params.assigneeId)
      return this.jsonApiService.buildSingle(this.descriptor.model, visible);

    await this.taskRepository.setAssignee({ taskId: previous.id, assigneeId: params.assigneeId });
    return this.afterWrite(previous);
  }

  async clearAssignee(params: { taskId: string }): Promise<JsonApiSingleDocument> {
    const { visible, stored: previous } = await this.loadForWrite(params.taskId);
    if (!previous.assignee?.id) return this.jsonApiService.buildSingle(this.descriptor.model, visible);

    await this.taskRepository.clearAssignee({ taskId: previous.id });
    return this.afterWrite(previous);
  }

  async deleteTask(params: { taskId: string }): Promise<void> {
    const { stored: previous } = await this.loadForWrite(params.taskId);
    await this.taskRepository.deleteWithComments({ taskId: previous.id });
    this.emit(TodosEvent.TaskDeleted, { task: previous, changes: [] });
  }

  /** DELETE tasks/:taskId through createCrudHandlers: deletes the comments too and announces it. */
  async delete(params: { id: string }): Promise<void> {
    return this.deleteTask({ taskId: params.id });
  }

  /** How app code sets a read-only link (never accepted from a request). */
  async setReadOnlyLink(params: { taskId: string; key: string; ids: string[] }): Promise<JsonApiSingleDocument> {
    const entry = linkRelationships(this.config).find((candidate) => candidate.key === params.key);
    if (!entry?.readOnly) throw new BadRequestException(`${params.key} is not a read-only link`);

    const { stored: previous } = await this.loadForWrite(params.taskId);
    await this.taskRepository.setReadOnlyLink({ taskId: previous.id, key: params.key, ids: params.ids });
    return this.afterWrite(previous);
  }

  /**
   * The inherited helper writes without reading the task: the read rule is applied first. For a
   * record link, a record the user cannot read is a 404, and a stored one is left as it is.
   */
  async addToRelationshipFromDTO(
    params: Parameters<AbstractService<Task, Record<string, RelationshipDef>>["addToRelationshipFromDTO"]>[0],
  ): Promise<JsonApiSingleDocument> {
    const { visible, stored } = await this.loadForWrite(params.id);
    const key = params.relationship;
    if (!this.writableRecordLinks().some((entry) => entry.key === key)) return super.addToRelationshipFromDTO(params);

    const items = [params.data].flat();
    await this.resolveLinks({ key, sent: items.map((item) => item.id), visible, stored });
    const storedIds = idsOf(stored[key]);
    const added = items.filter((item) => !storedIds.includes(item.id));
    if (added.length === 0) return this.jsonApiService.buildSingle(this.descriptor.model, visible);
    return super.addToRelationshipFromDTO({ ...params, data: added });
  }

  /**
   * As the inherited helper, after the read rule. A stored record the user cannot see is kept, with
   * the same answer as for an id that is not linked. It does not call `super`, whose answer re-reads
   * the task and would be a 404 for a removal that succeeded and ended the caller's own access.
   */
  async removeFromRelationshipFromDTO(params: {
    id: string;
    relationship: string;
    data: { id: string; type: string }[];
  }): Promise<JsonApiSingleDocument> {
    const { visible, stored } = await this.loadForWrite(params.id);
    const visibleIds = idsOf(visible[params.relationship]);
    const hidden = idsOf(stored[params.relationship]).filter((id) => !visibleIds.includes(id));
    await this.taskRepository.removeFromRelationship({
      id: params.id,
      relationship: params.relationship,
      itemIds: params.data.map((item) => item.id).filter((id) => !hidden.includes(id)),
    });
    return this.buildVisible(params.id);
  }

  /**
   * Every record the task links to through the configured relationships, the ones the user cannot
   * see included; [] when the task is gone. For cache clearing only, never for a client.
   */
  async findLinkedElements(params: { taskId: string }): Promise<Array<{ type: string; id: string }>> {
    const task = await this.taskRepository.findStoredTask({ taskId: params.taskId });
    if (!task) return [];
    return linkRelationships(this.config).flatMap((entry) =>
      idsOf(task[entry.key]).map((id) => ({ type: entry.model.endpoint, id })),
    );
  }

  /** Refuses a request that sends an immutable link with a value other than the stored one. */
  private assertImmutableLinksUnchanged(previous: Task, data: JsonApiDTOData): void {
    for (const entry of linkRelationships(this.config)) {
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

  private writableRecordLinks(): TodosRelationshipConfig[] {
    return linkRelationships(this.config).filter(isWritableRecordLink);
  }

  /**
   * The task before a write: `visible` as the user reads it (404 when they cannot see it) and
   * `stored` with every link. Only `visible` may be sent to a client.
   */
  private async loadForWrite(taskId: string): Promise<{ visible: Task; stored: Task }> {
    await this.assertMayReadTasks();
    const visible = await this.requireTask(taskId);
    if (!linkRelationships(this.config).some((entry) => entry.access === "record")) return { visible, stored: visible };
    return { visible, stored: await this.requireStoredTask(taskId) };
  }

  /**
   * 403 unless the caller holds Read on Task. A write route is gated on its own action only, and it
   * answers with the task, so a role with Update but not Read would read it. An automated job has no
   * permissions to ask for; without a user the repository's read rule already refuses.
   */
  private async assertMayReadTasks(): Promise<void> {
    if (this.clsService.get("isAutomatedJob")) return;
    const userId = this.clsService.get<string | undefined>("userId");
    if (!userId) return;
    if (!(await this.rbac.can({ userId, moduleId: TODOS_MODULE_IDS.Task, action: "read" })))
      throw new ForbiddenException("Reading tasks is not allowed");
  }

  private async requireStoredTask(taskId: string): Promise<Task> {
    const task = await this.taskRepository.findStoredTask({ taskId });
    if (!task) throw new NotFoundException("Task not found");
    return task;
  }

  /**
   * The ids to write for one link. For a record link: a stored id is always accepted, a new one
   * only when the user can read its record (else 404), and the stored ids the user cannot see are
   * added back. Any other link is written as sent.
   */
  private async resolveLinks(params: {
    key: string;
    sent: string[];
    visible?: Task;
    stored?: Task;
  }): Promise<string[]> {
    if (!this.writableRecordLinks().some((entry) => entry.key === params.key)) return params.sent;

    const sent = [...new Set(params.sent)];
    const storedIds = idsOf(params.stored?.[params.key]);
    const visibleIds = idsOf(params.visible?.[params.key]);

    const added = sent.filter((id) => !storedIds.includes(id));
    if (added.length > 0) {
      const readable = await this.taskRepository.findReadableLinkedIds({ key: params.key, ids: added });
      if (added.some((id) => !readable.includes(id))) throw new NotFoundException("Linked record not found");
    }

    const hidden = storedIds.filter((id) => !visibleIds.includes(id));
    return [...new Set([...sent, ...hidden])];
  }

  /** The task as the user reads it after a write, or an empty document when they no longer can. */
  private async buildVisible(taskId: string): Promise<JsonApiSingleDocument> {
    const visible = await this.taskRepository.findTask({ taskId });
    if (!visible) return this.jsonApiService.buildEmpty();
    return this.jsonApiService.buildSingle(this.descriptor.model, visible);
  }

  /**
   * Reads the task after a write, announces what changed and returns the document. `completion`
   * is the value this request's guarded transition set (completeOnce); only then is a completion
   * or reopening announced, so a change made by a simultaneous request is never announced twice.
   */
  private async afterWrite(previous: Task, completion?: boolean): Promise<JsonApiSingleDocument> {
    const next = await this.requireStoredTask(previous.id);
    await this.emitChanges({ previous, next, completion });
    return this.buildVisible(previous.id);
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

    const changedLinks = linkRelationships(this.config)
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
