import {
  AbstractRepository,
  buildListOrderByClause,
  codeOrderBy,
  type CodeOrderBy,
  EntityDescriptor,
  JsonApiCursorInterface,
  Neo4jService,
  RelationshipDef,
  SecurityService,
  SortCriterion,
  updateRelationshipQuery,
  userMeta,
} from "@carlonicora/nestjs-neo4jsonapi";
import { BadRequestException, Inject, Injectable } from "@nestjs/common";
import { ClsService } from "nestjs-cls";
import { isoInstant } from "../../common/iso-instant";
import { buildTaskAccessPredicate, relationshipHop } from "../../common/task-access";
import {
  linkRelationships,
  TASK_DESCRIPTOR,
  TODOS_CONFIG,
  type TodosModuleConfig,
  type TodosRelationshipConfig,
} from "../../config/todos.config";
import type { TaskCompletedFilter } from "../../../shared/task.completed.filter";
import { TASK_COMMENT_EDGE, taskCommentMeta } from "../../taskcomment/entities/taskcomment.meta";
import type { Task } from "../entities/task";
import { taskMeta } from "../entities/task.meta";

export type TaskListFilters = {
  term?: string;
  completedFilter?: TaskCompletedFilter | string;
  filterPriority?: string[];
  orderByFields?: SortCriterion[];
  fetchAll?: boolean;
} & TaskWindow;

/** The timeline's date window, both `YYYY-MM-DD` or neither; validated by the service. */
export type TaskWindow = { windowFrom: string; windowTo: string } | { windowFrom?: undefined; windowTo?: undefined };

/** Priority as a rank (high, medium, low, then none), so `priority` never sorts alphabetically (spec call C14). */
const TASK_PRIORITY_RANK = codeOrderBy(
  `CASE ${taskMeta.nodeName}.priority WHEN 'high' THEN 1 WHEN 'medium' THEN 2 WHEN 'low' THEN 3 ELSE 4 END`,
);

/** The task lists' order when no sort is requested: priority rank, then due date. */
const TASK_DEFAULT_ORDER = codeOrderBy(`${TASK_PRIORITY_RANK}, ${taskMeta.nodeName}.dueDate`);

/** The single definition of "overdue", shared by the dashboard tile count and the list filter. */
const TASK_OVERDUE_RULE = `${taskMeta.nodeName}.completed = false AND ${taskMeta.nodeName}.dueDate IS NOT NULL AND date(${taskMeta.nodeName}.dueDate) < date()`;

/** Keys of the fixed user links: never a "linked record" of findByLinked. */
const USER_KEYS = ["owner", "assignee"];

/**
 * Tasks of the caller's company. The descriptor is built in TodosModule.forRoot from the app's
 * configuration and injected (as ContentModule does with CONTENT_DESCRIPTOR).
 *
 * Every read applies the read rule (`buildUserHasAccess`); the hand-written writes are
 * `setCompleted` (guarded transition), `deleteWithComments` and `setReadOnlyLink`. Links and the
 * assignee are written through the generic `patch`, which runs the company check.
 */
@Injectable()
export class TaskRepository extends AbstractRepository<Task, Record<string, RelationshipDef>> {
  constructor(
    neo4j: Neo4jService,
    securityService: SecurityService,
    clsService: ClsService,
    @Inject(TASK_DESCRIPTOR) protected readonly descriptor: EntityDescriptor<Task, Record<string, RelationshipDef>>,
    @Inject(TODOS_CONFIG) private readonly config: TodosModuleConfig,
  ) {
    super(neo4j, securityService, clsService);
  }

  /** The owner edge type, from the descriptor (both fixed user links point out of the task). */
  private get ownerEdge(): string {
    return this.descriptor.relationships.owner.relationship;
  }

  /** The assignee edge type, from the descriptor. */
  private get assigneeEdge(): string {
    return this.descriptor.relationships.assignee.relationship;
  }

  /**
   * The read rule (`buildTaskAccessPredicate`): a user sees a task they created, a task assigned to
   * them, or a task linked through a relationship whose `access` admits them. Automated jobs bypass
   * it; with no bound `currentUser` it fails closed (an unbound alias inside EXISTS would match any user).
   * Continuation-safe: the base contract splices this AFTER segments that may end in a WHERE
   * clause, so it opens with WITH, never WHERE. Overrides the base no-op hook.
   */
  protected buildUserHasAccess(): string {
    const isAutomatedJob = this.clsService.get("isAutomatedJob");
    if (isAutomatedJob) return ``;

    const { nodeName } = this.descriptor.model;
    // The aliases initQuery() bound, as AbstractRepository.boundRequestAliases() computes them.
    const bindsRequestContext = this.neo4j.bindsRequestContext !== false;
    const companyId = bindsRequestContext && this.clsService.get("companyId");
    const userId = bindsRequestContext && this.clsService.get("userId");
    const carried = [nodeName, ...(companyId ? [`company`] : []), ...(userId ? [`currentUser`] : [])].join(", ");

    // Closed with a WITH as well, so a caller's following WHERE stays valid Cypher.
    if (!userId) return `WITH ${carried} WHERE false WITH ${carried}`;

    return `
      WITH ${carried}
      WHERE ${buildTaskAccessPredicate({
        config: this.config,
        taskAlias: nodeName,
        userAlias: `currentUser`,
        ownerEdge: this.ownerEdge,
        assigneeEdge: this.assigneeEdge,
        securityService: this.securityService,
      })}
      WITH ${carried}
    `;
  }

  /** The links whose records are shown only to users who may read them (`access: "record"`). */
  private get recordLinks(): TodosRelationshipConfig[] {
    return linkRelationships(this.config).filter((entry) => entry.access === "record");
  }

  /** The library's read rule for a linked record. Its label is not the route's own, hence `related`. */
  private linkedRecordAccess(entry: TodosRelationshipConfig, alias: string): string {
    return this.securityService.recordAccess({
      label: entry.model.labelName,
      alias,
      action: "read",
      related: true,
    });
  }

  /**
   * A link with `access: "record"` returns only the records the reader may read: the rule goes
   * between the pattern and the item of the list column.
   */
  protected buildListColumns(name: string, rel: RelationshipDef): string[] {
    const columns = super.buildListColumns(name, rel);
    const entry = this.recordLinks.find((candidate) => candidate.key === name);
    if (!entry) return columns;
    const rule = this.linkedRecordAccess(entry, `${this.descriptor.model.nodeName}_${name}`);
    // A function replacer: the rule holds `$currentUserId`, and `$` is special in a replacement string.
    return columns.map((column) => {
      // Without the separator the rule would be left out and hidden records returned: refuse instead.
      if (!column.includes(" | ")) throw new Error(`nja-todos: cannot apply the read rule to "${name}"`);
      return column.replace(" | ", () => ` WHERE ${rule} | `);
    });
  }

  /**
   * Adds `task_hiddenLinks`: true when the task has a link to a record the reader may not read.
   * The column says that some are hidden, never which. A `grantOnly` relationship is no link and
   * does not count.
   */
  protected buildReturnStatement(): string {
    const statement = super.buildReturnStatement();
    const { nodeName } = this.descriptor.model;
    const hidden = this.recordLinks.map((entry, index) => {
      const alias = `hidden_${index}`;
      return `EXISTS { MATCH (${nodeName})${relationshipHop(entry)}(${alias}:${entry.model.labelName}) WHERE NOT (${this.linkedRecordAccess(entry, alias)}) }`;
    });
    return hidden.length === 0 ? statement : `${statement}, (${hidden.join(" OR ")}) AS ${nodeName}_hiddenLinks`;
  }

  /**
   * Leaves the `access: "record"` links out of the library's own link check on a full write: the
   * service checks the ids that are new, and a stored link the saver may no longer see is kept,
   * where the library would answer 403. The company check (`assertRelatedInCompany`) walks the
   * relationships by itself and still runs on every id.
   */
  protected relatedIdsFor(
    params: Record<string, any>,
    mode: "create" | "put" | "patch" | "add",
    relationship?: string,
  ): { label: string; ids: string[] }[] {
    if (mode === "add") return super.relatedIdsFor(params, mode, relationship);
    const checked = { ...params };
    for (const entry of this.recordLinks) checked[entry.key] = undefined;
    return super.relatedIdsFor(checked, mode, relationship);
  }

  /** Neo4j's own parser refuses some of the ISO forms the DTO accepts, so each end of the slot is written as a full
   *  instant. A value that is not a date goes on as it is, for Neo4j to refuse. */
  private withInstants(params: { id: string; [key: string]: any }): { id: string; [key: string]: any } {
    const written = { ...params };
    for (const field of ["startsAt", "endsAt"]) {
      if (typeof written[field] !== "string") continue;
      const instant = isoInstant(written[field]);
      if (!Number.isNaN(instant)) written[field] = new Date(instant).toISOString();
    }
    return written;
  }

  async create(params: { id: string; [key: string]: any }): Promise<void> {
    return super.create(this.withInstants(params));
  }

  async put(params: { id: string; [key: string]: any }): Promise<void> {
    return super.put(this.withInstants(params));
  }

  async patch(params: { id: string; [key: string]: any }): Promise<void> {
    return super.patch(this.withInstants(params));
  }

  async onModuleInit() {
    await super.onModuleInit();

    await this.neo4j.writeOne({
      query: `CREATE INDEX task_completed IF NOT EXISTS FOR (${taskMeta.nodeName}:${taskMeta.labelName}) ON (${taskMeta.nodeName}.completed)`,
    });
    if (this.config.timeline)
      await this.neo4j.writeOne({
        query: `CREATE INDEX task_starts_at IF NOT EXISTS FOR (${taskMeta.nodeName}:${taskMeta.labelName}) ON (${taskMeta.nodeName}.startsAt)`,
      });
    await this.neo4j.writeOne({
      query: `CREATE INDEX task_due_date IF NOT EXISTS FOR (${taskMeta.nodeName}:${taskMeta.labelName}) ON (${taskMeta.nodeName}.dueDate)`,
    });
  }

  /**
   * The ORDER BY of a task list: the validated sort (`orderByFields`, from the service's
   * `parseSort`), else `defaultOrderBy`. `priority` sorts by its rank, never alphabetically.
   */
  private listOrderBy(orderByFields?: SortCriterion[], defaultOrderBy: CodeOrderBy = TASK_DEFAULT_ORDER): string {
    return buildListOrderByClause({
      nodeAlias: taskMeta.nodeName,
      sort: orderByFields,
      defaultOrderBy,
      expressions: { priority: TASK_PRIORITY_RANK },
    });
  }

  private completedFilterClause(completedFilter: string | undefined, prefix: "WHERE" | "AND"): string {
    if (completedFilter === "completed") return `${prefix} ${taskMeta.nodeName}.completed = true`;
    if (completedFilter === "all") return "";
    if (completedFilter === "overdue") return `${prefix} ${TASK_OVERDUE_RULE}`;
    return `${prefix} ${taskMeta.nodeName}.completed = false`; // default: uncompleted
  }

  /**
   * The timeline's window (spec §6): a slot overlapping it, a day's margin each side for the
   * reader's time zone, or a task with no slot due inside it.
   */
  private windowClause(params: TaskListFilters): string | undefined {
    if (!params.windowFrom) return undefined;
    const task = taskMeta.nodeName;
    return `(
        (${task}.startsAt IS NOT NULL AND ${task}.endsAt IS NOT NULL
          AND ${task}.startsAt < datetime($windowTo) + duration({days: 2})
          AND ${task}.endsAt >= datetime($windowFrom) - duration({days: 1}))
        OR (${task}.startsAt IS NULL AND ${task}.dueDate IS NOT NULL
          AND ${task}.dueDate >= date($windowFrom) AND ${task}.dueDate <= date($windowTo))
      )`;
  }

  async findFiltered(params: TaskListFilters & { cursor?: JsonApiCursorInterface }): Promise<Task[]> {
    const window = this.windowClause(params);
    const query = this.neo4j.initQuery({
      cursor: params.cursor,
      serialiser: this.descriptor.model,
      fetchAll: params.fetchAll,
    });

    query.queryParams = {
      ...query.queryParams,
      term: params.term,
      filterPriority: params.filterPriority,
      windowFrom: params.windowFrom,
      windowTo: params.windowTo,
    };

    query.query += `
      ${this.buildDefaultMatch()}
      ${this.securityService.userHasAccess({ validator: () => this.buildUserHasAccess() })}
      ${this.completedFilterClause(params.completedFilter, "WHERE")} WITH ${taskMeta.nodeName}
      ${window ? `WHERE ${window} WITH ${taskMeta.nodeName}` : ""}
      ${params.filterPriority ? `WHERE ${taskMeta.nodeName}.priority IN $filterPriority WITH ${taskMeta.nodeName}` : ""}
      ${params.term ? `WHERE toLower(${taskMeta.nodeName}.name) CONTAINS toLower($term)` : ""}
      WITH ${taskMeta.nodeName}
      ${this.listOrderBy(params.orderByFields)}
      {CURSOR}

      ${this.buildReturnStatement()}
    `;

    return this.neo4j.readMany(query);
  }

  async findByUser(
    params: TaskListFilters & { userId: string; creator?: boolean; cursor?: JsonApiCursorInterface },
  ): Promise<Task[]> {
    const window = this.windowClause(params);
    const query = this.neo4j.initQuery({
      cursor: params.cursor,
      serialiser: this.descriptor.model,
      fetchAll: params.fetchAll,
    });

    query.queryParams = {
      ...query.queryParams,
      userId: params.userId,
      term: params.term,
      filterPriority: params.filterPriority,
      windowFrom: params.windowFrom,
      windowTo: params.windowTo,
    };

    query.query += `
      ${this.buildDefaultMatch()}
      ${this.securityService.userHasAccess({ validator: () => this.buildUserHasAccess() })}
      ${
        params.creator
          ? `
            WHERE (${taskMeta.nodeName})-[:${this.ownerEdge}]->(:${userMeta.labelName} {id: $userId})
          `
          : `
            WHERE (${taskMeta.nodeName})-[:${this.assigneeEdge}]->(:${userMeta.labelName} {id: $userId})
          `
      }


      ${this.completedFilterClause(params.completedFilter, "AND")}
      ${window ? `AND ${window}` : ""}
      ${params.filterPriority ? `AND ${taskMeta.nodeName}.priority IN $filterPriority` : ""}
      ${params.term ? `AND toLower(${taskMeta.nodeName}.name) CONTAINS toLower($term)` : ""}
      WITH ${taskMeta.nodeName}
      ${this.listOrderBy(params.orderByFields)}
      {CURSOR}

      ${this.buildReturnStatement()}
    `;

    return this.neo4j.readMany(query);
  }

  async findByLinked(
    params: TaskListFilters & { key: string; relatedId: string; cursor?: JsonApiCursorInterface },
  ): Promise<Task[]> {
    const rel = USER_KEYS.includes(params.key) ? undefined : this.descriptor.relationships[params.key];
    if (!rel) throw new BadRequestException("Unknown task relationship");

    // The edge type and label are code from the configuration; relatedId is a parameter.
    const { labelName } = rel.model;
    const edge = rel.direction === "out" ? `-[:${rel.relationship}]->` : `<-[:${rel.relationship}]-`;
    // A record the user cannot read lists nothing, not even the tasks they see another way: a task
    // in this list would tell them that it is linked to that record.
    const recordLink = this.recordLinks.find((entry) => entry.key === params.key);
    const hop = recordLink
      ? `WHERE EXISTS { MATCH (${taskMeta.nodeName})${edge}(linked:${labelName} {id: $relatedId}) WHERE ${this.linkedRecordAccess(recordLink, "linked")} }`
      : `WHERE (${taskMeta.nodeName})${edge}(:${labelName} {id: $relatedId})`;

    const window = this.windowClause(params);
    const query = this.neo4j.initQuery({
      cursor: params.cursor,
      serialiser: this.descriptor.model,
      fetchAll: params.fetchAll,
    });

    query.queryParams = {
      ...query.queryParams,
      relatedId: params.relatedId,
      term: params.term,
      filterPriority: params.filterPriority,
      windowFrom: params.windowFrom,
      windowTo: params.windowTo,
    };

    query.query += `
      ${this.buildDefaultMatch()}
      ${this.securityService.userHasAccess({ validator: () => this.buildUserHasAccess() })}
      ${hop}
      ${this.completedFilterClause(params.completedFilter, "AND")} WITH ${taskMeta.nodeName}
      ${window ? `WHERE ${window} WITH ${taskMeta.nodeName}` : ""}
      ${params.filterPriority ? `WHERE ${taskMeta.nodeName}.priority IN $filterPriority WITH ${taskMeta.nodeName}` : ""}
      ${params.term ? `WHERE toLower(${taskMeta.nodeName}.name) CONTAINS toLower($term)` : ""}
      WITH ${taskMeta.nodeName}
      ${this.listOrderBy(params.orderByFields)}
      {CURSOR}

      ${this.buildReturnStatement()}
    `;

    return this.neo4j.readMany(query);
  }

  /**
   * One task by id. Not the inherited `findById`: that answers 403 for another company's id, and
   * a task of another company, or one the read rule hides, must look exactly like a missing one.
   */
  async findTask(params: { taskId: string }): Promise<Task | null> {
    const query = this.neo4j.initQuery({ serialiser: this.descriptor.model });

    query.queryParams = {
      ...query.queryParams,
      searchValue: params.taskId,
    };

    query.query += `
      ${this.buildDefaultMatch({ searchField: "id" })}
      ${this.securityService.userHasAccess({ validator: () => this.buildUserHasAccess() })}
      ${this.buildReturnStatement()}
    `;

    return this.neo4j.readOne(query);
  }

  /**
   * The task as stored, whoever asks: no read rule on the task and every link returned, so a save
   * can keep the links its author may not see. Company scoped as every read. For the service's own
   * use: never serialise what it returns.
   */
  async findStoredTask(params: { taskId: string }): Promise<Task | null> {
    // The rule text is written while the query is built, so building belongs inside runAsSystem too.
    return this.securityService.runAsSystem(async () => {
      const query = this.neo4j.initQuery({ serialiser: this.descriptor.model });

      query.queryParams = {
        ...query.queryParams,
        searchValue: params.taskId,
      };

      query.query += `
        ${this.buildDefaultMatch({ searchField: "id" })}
        ${this.buildReturnStatement()}
      `;

      return this.neo4j.readOne(query);
    });
  }

  /**
   * The ids, of those given, that the current user may link through `key`: for `access: "record"`,
   * records of the company that the library's read rule lets them read; any other link has no
   * reader rule and returns the ids unchanged.
   */
  async findReadableLinkedIds(params: { key: string; ids: string[] }): Promise<string[]> {
    const entry = linkRelationships(this.config).find((candidate) => candidate.key === params.key);
    if (!entry) throw new Error(`nja-todos: findReadableLinkedIds cannot read ${params.key} (unknown)`);
    if (entry.access !== "record" || params.ids.length === 0) return params.ids;

    return this.readableRelatedIds({ label: entry.model.labelName, ids: params.ids });
  }

  /**
   * Whether the current user can open the task: the read rule, and Read on Tasks itself, which no
   * request gate has checked when the question comes from another record's route or from a job.
   */
  async isVisible(params: { taskId: string }): Promise<boolean> {
    const { nodeName, labelName } = this.descriptor.model;
    const query = this.neo4j.initQuery({ serialiser: this.descriptor.model });
    query.query += `
      ${this.buildDefaultMatch({ searchField: "id" })}
      ${this.securityService.userHasAccess({ validator: () => this.buildUserHasAccess() })}
      WHERE ${this.securityService.recordAccess({ label: labelName, alias: nodeName, action: "read", related: true })}
      RETURN ${nodeName}.id AS id
    `;

    const rows = await this.neo4j.readScalars({
      query: query.query,
      queryParams: { ...query.queryParams, searchValue: params.taskId },
      map: (row) => String(row.id),
    });
    return rows.length > 0;
  }

  /** Replaces the given links through the generic patch (company check, only the keys passed). */
  async replaceLinks(params: { taskId: string; links: Record<string, string[]> }): Promise<void> {
    for (const key of Object.keys(params.links)) {
      const entry = this.config.relationships.find((candidate) => candidate.key === key);
      if (!entry) throw new Error(`nja-todos: replaceLinks cannot write ${key} (unknown)`);
      if (entry.immutable) throw new Error(`nja-todos: replaceLinks cannot write ${key} (immutable)`);
      if (entry.readOnly) throw new Error(`nja-todos: replaceLinks cannot write ${key} (readOnly)`);
      if (entry.grantOnly) throw new Error(`nja-todos: replaceLinks cannot write ${key} (grantOnly)`);
    }
    await this.patch({ id: params.taskId, ...params.links });
  }

  async setAssignee(params: { taskId: string; assigneeId: string }): Promise<void> {
    await this.patch({ id: params.taskId, assignee: params.assigneeId });
  }

  /** An empty list makes the generic patch delete the assignee edge. */
  async clearAssignee(params: { taskId: string }): Promise<void> {
    await this.patch({ id: params.taskId, assignee: [] });
  }

  /**
   * Guarded transition (references/backend/07-queue-workers.md § "The guarded state transition"):
   * the first SET takes the node's write lock, then the stored value is checked. Of two
   * simultaneous requests the second waits, reads the committed value and matches nothing.
   * Returns true only when this call changed `completed`.
   */
  async setCompleted(params: { taskId: string; completed: boolean }): Promise<boolean> {
    const query = this.neo4j.initQuery({ serialiser: this.descriptor.model });
    query.queryParams = { ...query.queryParams, searchValue: params.taskId, completed: params.completed };
    query.query += `
      ${this.buildDefaultMatch({ searchField: "id" })}
      SET ${taskMeta.nodeName}.completedLock = datetime()
      WITH ${taskMeta.nodeName}
      WHERE coalesce(${taskMeta.nodeName}.completed, false) <> $completed
      SET ${taskMeta.nodeName}.completed = $completed, ${taskMeta.nodeName}.updatedAt = datetime()
      WITH ${taskMeta.nodeName}
      ${this.buildReturnStatement()}
    `;
    return !!(await this.neo4j.writeOne(query));
  }

  async deleteWithComments(params: { taskId: string }): Promise<void> {
    const query = this.neo4j.initQuery({ serialiser: this.descriptor.model });
    query.queryParams = { ...query.queryParams, searchValue: params.taskId };
    query.query += `
      ${this.buildDefaultMatch({ searchField: "id" })}
      OPTIONAL MATCH (${taskMeta.nodeName})-[:${TASK_COMMENT_EDGE}]->(${taskCommentMeta.nodeName}:${taskCommentMeta.labelName})
      WITH ${taskMeta.nodeName}, collect(${taskCommentMeta.nodeName}) AS comments
      FOREACH (comment IN comments | DETACH DELETE comment)
      DETACH DELETE ${taskMeta.nodeName}
    `;
    await this.neo4j.writeOne(query);
  }

  /**
   * Writes a readOnly link (the generic writers skip those). Hand-written relationship Cypher, so
   * the ids are checked against the company first (references/backend/01-entity-basics.md
   * § "Relationship Writes: the Company Check"), and the link itself is company-scoped.
   */
  async setReadOnlyLink(params: { taskId: string; key: string; ids: string[] }): Promise<void> {
    const rel = this.descriptor.relationships[params.key];
    if (!rel?.readOnly) throw new Error(`nja-todos: ${params.key} is not readOnly`);

    await this.neo4j.validateRelatedNodes({
      nodes: params.ids.map((id) => ({ id, label: rel.model.labelName })),
    });

    const query = this.neo4j.initQuery({ serialiser: this.descriptor.model });
    query.queryParams = { ...query.queryParams, searchValue: params.taskId, linkIds: params.ids };
    query.query += `
      ${this.buildDefaultMatch({ searchField: "id" })}
      SET ${taskMeta.nodeName}.updatedAt = datetime()
      ${updateRelationshipQuery({
        node: taskMeta.nodeName,
        relationshipName: rel.relationship,
        relationshipToNode: rel.direction === "out",
        label: rel.model.labelName,
        param: "linkIds",
        values: params.ids,
        queryParams: query.queryParams,
        companyScoped: true,
      })}
    `;
    await this.neo4j.writeOne(query);
  }
}
