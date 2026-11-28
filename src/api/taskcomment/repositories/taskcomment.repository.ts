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
import { TASK_COMMENT_DESCRIPTOR } from "../../config/todos.config";
import { taskMeta } from "../../task/entities/task.meta";
import type { TaskComment } from "../entities/taskcomment";
import { TASK_COMMENT_EDGE, taskCommentMeta } from "../entities/taskcomment.meta";

/**
 * Comments of the caller's company. A comment's visibility comes from its task, which
 * TaskCommentService loads through TaskRepository.findTask before any comment read or write.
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
  ) {
    super(neo4j, securityService, clsService);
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
      ${this.buildReturnStatement()}
    `;
    return this.neo4j.readOne(query);
  }

  async findAuthorId(params: { id: string }): Promise<string | undefined> {
    return (await this.findComment(params))?.owner?.id;
  }
}
