import {
  AbstractService,
  EndpointCreator,
  formatLocalDate,
  HttpMethod,
  Modules,
  type NextRef,
  type PreviousRef,
  type TotalRef,
} from "@carlonicora/nextjs-jsonapi/core";
import type { TaskCompletedFilter } from "../../../shared/task.completed.filter";
import {
  TASK_ASSIGNEE_PATH,
  TASK_RELATIONSHIPS_PATH,
  TASK_TOGGLE_COMPLETE_PATH,
} from "../../../shared/todos.endpoints";
import { getTodosConfig } from "../../config/todos.config";
import { TodosModules } from "../../todos.modules";
import type { TaskInput, TaskInterface } from "./TaskInterface";

export type TaskListParams = {
  search?: string;
  completedFilter?: TaskCompletedFilter;
  filterPriority?: string;
  fetchAll?: boolean;
  /** Caps the page; the JSON:API paginator reads it as page[size]. */
  pageSize?: number;
  sort?: string;
  next?: NextRef;
  prev?: PreviousRef;
  /** Filled with the response's meta.total. */
  total?: TotalRef;
} & TaskWindow;

/** The first and last calendar day to read tasks for: both or neither. */
type TaskWindow = { windowFrom: Date; windowTo: Date } | { windowFrom?: undefined; windowTo?: undefined };

export class TaskService extends AbstractService {
  private static addListParams(endpoint: EndpointCreator, params: TaskListParams): EndpointCreator {
    if (params.filterPriority) endpoint.addAdditionalParam("filterPriority", params.filterPriority);
    if (params.completedFilter) endpoint.addAdditionalParam("completedFilter", params.completedFilter);
    if (params.search) endpoint.addAdditionalParam("search", params.search);
    if (params.fetchAll) endpoint.addAdditionalParam("fetchAll", "true");
    if (params.pageSize) endpoint.addAdditionalParam("page[size]", String(params.pageSize));
    if (params.sort) endpoint.addAdditionalParam("sort", params.sort);
    if (params.windowFrom) {
      endpoint.addAdditionalParam("windowFrom", formatLocalDate(params.windowFrom));
      endpoint.addAdditionalParam("windowTo", formatLocalDate(params.windowTo));
    }
    return endpoint;
  }

  static async findOne(params: { id: string }): Promise<TaskInterface> {
    return this.callApi<TaskInterface>({
      type: TodosModules.Task,
      method: HttpMethod.GET,
      endpoint: new EndpointCreator({ endpoint: TodosModules.Task, id: params.id }).generate(),
      suppressGlobalError: true,
    });
  }

  static async findMany(params: TaskListParams): Promise<TaskInterface[]> {
    const endpoint = this.addListParams(new EndpointCreator({ endpoint: TodosModules.Task }), params);

    return this.callApi<TaskInterface[]>({
      type: TodosModules.Task,
      method: HttpMethod.GET,
      endpoint: endpoint.generate(),
      next: params.next,
      previous: params.prev,
      total: params.total,
      suppressGlobalError: true,
    });
  }

  static async findManyByRelated(params: TaskListParams & { key: string; id: string }): Promise<TaskInterface[]> {
    const relationship = getTodosConfig().relationships.find((r) => r.key === params.key);
    if (!relationship) throw new Error(`nja-todos: no relationship "${params.key}" is configured`);

    const endpoint = this.addListParams(
      new EndpointCreator({ endpoint: relationship.module(), id: params.id, childEndpoint: TodosModules.Task }),
      params,
    );

    return this.callApi<TaskInterface[]>({
      type: TodosModules.Task,
      method: HttpMethod.GET,
      endpoint: endpoint.generate(),
      next: params.next,
      previous: params.prev,
      total: params.total,
      suppressGlobalError: true,
    });
  }

  static async findManyByUser(
    params: TaskListParams & { userId: string; creator?: boolean },
  ): Promise<TaskInterface[]> {
    const endpoint = new EndpointCreator({
      endpoint: Modules.User,
      id: params.userId,
      childEndpoint: TodosModules.Task,
    });
    if (params.creator) endpoint.addAdditionalParam("creator", "true");
    this.addListParams(endpoint, params);

    return this.callApi<TaskInterface[]>({
      type: TodosModules.Task,
      method: HttpMethod.GET,
      endpoint: endpoint.generate(),
      next: params.next,
      previous: params.prev,
      total: params.total,
      suppressGlobalError: true,
    });
  }

  static async create(params: TaskInput): Promise<TaskInterface> {
    return this.callApi<TaskInterface>({
      type: TodosModules.Task,
      method: HttpMethod.POST,
      endpoint: new EndpointCreator({ endpoint: TodosModules.Task }).generate(),
      input: params,
      suppressGlobalError: true,
    });
  }

  // The saves below answer undefined when the saver can no longer see the task.
  static async update(params: TaskInput): Promise<TaskInterface | undefined> {
    return this.callApi<TaskInterface | undefined>({
      type: TodosModules.Task,
      method: HttpMethod.PUT,
      endpoint: new EndpointCreator({ endpoint: TodosModules.Task, id: params.id }).generate(),
      input: params,
      suppressGlobalError: true,
    });
  }

  static async patch(params: TaskInput): Promise<TaskInterface | undefined> {
    return this.callApi<TaskInterface | undefined>({
      type: TodosModules.Task,
      method: HttpMethod.PATCH,
      endpoint: new EndpointCreator({ endpoint: TodosModules.Task, id: params.id }).generate(),
      input: params,
      suppressGlobalError: true,
    });
  }

  static async patchRelationships(params: {
    id: string;
    related: Record<string, string | string[] | undefined>;
  }): Promise<TaskInterface | undefined> {
    const input: TaskInput = { id: params.id, related: params.related };

    return this.callApi<TaskInterface | undefined>({
      type: TodosModules.Task,
      method: HttpMethod.PATCH,
      endpoint: new EndpointCreator({
        endpoint: TodosModules.Task,
        id: params.id,
        childEndpoint: TASK_RELATIONSHIPS_PATH,
      }).generate(),
      input,
      suppressGlobalError: true,
    });
  }

  static async toggleComplete(params: { taskId: string; completed: boolean }): Promise<TaskInterface | undefined> {
    const input: TaskInput = { id: params.taskId, completed: params.completed };

    return this.callApi<TaskInterface | undefined>({
      type: TodosModules.Task,
      method: HttpMethod.PATCH,
      endpoint: new EndpointCreator({
        endpoint: TodosModules.Task,
        id: params.taskId,
        childEndpoint: TASK_TOGGLE_COMPLETE_PATH,
      }).generate(),
      input,
      suppressGlobalError: true,
    });
  }

  static async changeAssignee(params: { taskId: string; assigneeId: string }): Promise<TaskInterface | undefined> {
    return this.callApi<TaskInterface | undefined>({
      type: TodosModules.Task,
      method: HttpMethod.PATCH,
      endpoint: new EndpointCreator({
        endpoint: TodosModules.Task,
        id: params.taskId,
        childEndpoint: TASK_ASSIGNEE_PATH,
        childId: params.assigneeId,
      }).generate(),
      suppressGlobalError: true,
    });
  }

  static async clearAssignee(params: { taskId: string }): Promise<void> {
    await this.callApi({
      type: TodosModules.Task,
      method: HttpMethod.DELETE,
      endpoint: new EndpointCreator({
        endpoint: TodosModules.Task,
        id: params.taskId,
        childEndpoint: TASK_ASSIGNEE_PATH,
      }).generate(),
      suppressGlobalError: true,
    });
  }

  static async delete(params: { id: string }): Promise<void> {
    await this.callApi({
      type: TodosModules.Task,
      method: HttpMethod.DELETE,
      endpoint: new EndpointCreator({ endpoint: TodosModules.Task, id: params.id }).generate(),
      suppressGlobalError: true,
    });
  }
}
