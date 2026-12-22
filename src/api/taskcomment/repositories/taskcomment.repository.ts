import {
  AbstractRepository,
  buildListOrderByClause,
  codeOrderBy,
  EntityDescriptor,
  JsonApiCursorInterface,
  Neo4jService,
  RelationshipDef,
  SecurityService,
} from "@carlonicora/nestjs-neo4jsonapi";
import { Inject, Injectable } from "@nestjs/common";
import { ClsService } from "nestjs-cls";
import { buildTaskAccessPredicate } from "../../common/task-access";
import {
  TASK_COMMENT_DESCRIPTOR,
  TASK_DESCRIPTOR,
  TODOS_CONFIG,
  type TodosModuleConfig,
} from "../../config/todos.config";
import type { Task } from "../../task/entities/task";
import { taskMeta } from "../../task/entities/task.meta";
import type { TaskComment } from "../entities/taskcomment";
import { TASK_COMMENT_EDGE, taskCommentMeta } from "../entities/taskcomment.meta";

/** The alias of a comment's task inside the read rule. */
const COMMENT_TASK_ALIAS = `${taskCommentMeta.nodeName}_${taskMeta.nodeName}`;

/**
 * Comments of the caller's company. Every read, the inherited ones included, applies the read rule
 * of the comment's task (`buildUserHasAccess`).
 * The generic writers write HAS_COMMENT (company check on the task id) and AUTHORED_BY (contextKey).
 */
@Injectable()
export class TaskCommentRepository extends AbstractRepository<TaskComment, Record<string, RelationshipDef>> {
  constructor(
    neo4j: Neo4jService,
    securityService: SecurityService,
    clsService: ClsService,
    @Inject(TASK_COMMENT_DESCRIPTOR)
    protected readonly descriptor: EntityDescriptor<TaskComment, Record<string, RelationshipDef>>,
    @Inject(TODOS_CONFIG) private readonly config: TodosModuleConfig,
    @Inject(TASK_DESCRIPTOR)
    private readonly taskDescriptor: EntityDescriptor<Task, Record<string, RelationshipDef>>,
  ) {
    super(neo4j, securityService, clsService);
  }

  /**
   * The read rule: a comment is visible to whoever may read its task, and holds Read on Task.
   * Automated jobs bypass it; with no bound `currentUser` it fails closed. As in TaskRepository,
   * it opens and closes with WITH, so it can follow a WHERE and be followed by one.
   */
  protected buildUserHasAccess(): string {
    if (this.clsService.get("isAutomatedJob")) return ``;

    const { nodeName } = this.descriptor.model;
    const aliases = this.boundRequestAliases();
    const carried = [nodeName, ...aliases].join(", ");
    if (!aliases.includes("currentUser")) return `WITH ${carried} WHERE false WITH ${carried}`;

    const taskAccess = buildTaskAccessPredicate({
      config: this.config,
      taskAlias: COMMENT_TASK_ALIAS,
      userAlias: "currentUser",
      ownerEdge: this.taskDescriptor.relationships.owner.relationship,
      assigneeEdge: this.taskDescriptor.relationships.assignee.relationship,
      securityService: this.securityService,
    });
    const taskRead = this.securityService.recordAccess({
      label: taskMeta.labelName,
      alias: COMMENT_TASK_ALIAS,
      action: "read",
      related: true,
    });

    return `
      WITH ${carried}
      WHERE EXISTS { MATCH (${COMMENT_TASK_ALIAS}:${taskMeta.labelName})-[:${TASK_COMMENT_EDGE}]->(${nodeName}) WHERE (${taskAccess}) AND ${taskRead} }
      WITH ${carried}
    `;
  }

  /** A task's comments, oldest first. */
  async findByTask(params: {
    taskId: string;
    fetchAll?: boolean;
    cursor?: JsonApiCursorInterface;
  }): Promise<TaskComment[]> {
    const query = this.neo4j.initQuery({
      serialiser: this.descriptor.model,
      cursor: params.cursor,
      fetchAll: params.fetchAll,
    });
    query.queryParams = { ...query.queryParams, taskId: params.taskId };
    query.query += `
      ${this.buildDefaultMatch()}
      ${this.securityService.userHasAccess({ validator: () => this.buildUserHasAccess() })}
      MATCH (:${taskMeta.labelName} {id: $taskId})-[:${TASK_COMMENT_EDGE}]->(${taskCommentMeta.nodeName})
      ${buildListOrderByClause({
        nodeAlias: taskCommentMeta.nodeName,
        defaultOrderBy: codeOrderBy(`${taskCommentMeta.nodeName}.createdAt ASC`),
      })}
      {CURSOR}
      ${this.buildReturnStatement()}
    `;
    return this.neo4j.readMany(query);
  }

  async findComment(params: { id: string }): Promise<TaskComment | null> {
    const query = this.neo4j.initQuery({ serialiser: this.descriptor.model });
    query.queryParams = { ...query.queryParams, searchValue: params.id };
    query.query += `
      ${this.buildDefaultMatch({ searchField: "id" })}
      ${this.securityService.userHasAccess({ validator: () => this.buildUserHasAccess() })}
      ${this.buildReturnStatement()}
    `;
    return this.neo4j.readOne(query);
  }

  async findAuthorId(params: { id: string }): Promise<string | undefined> {
    return (await this.findComment(params))?.owner?.id;
  }
}
