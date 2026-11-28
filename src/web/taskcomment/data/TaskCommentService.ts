import {
  AbstractService,
  EndpointCreator,
  HttpMethod,
  type NextRef,
  type PreviousRef,
} from "@carlonicora/nextjs-jsonapi/core";
import { TodosModules } from "../../todos.modules";
import type { TaskCommentInput, TaskCommentInterface } from "./TaskCommentInterface";

export class TaskCommentService extends AbstractService {
  static async findMany(params: {
    taskId: string;
    fetchAll?: boolean;
    next?: NextRef;
    prev?: PreviousRef;
  }): Promise<TaskCommentInterface[]> {
    const endpoint = new EndpointCreator({
      endpoint: TodosModules.Task,
      id: params.taskId,
      childEndpoint: TodosModules.TaskComment,
    });

    if (params.fetchAll) endpoint.addAdditionalParam("fetchAll", "true");

    return this.callApi<TaskCommentInterface[]>({
      type: TodosModules.TaskComment,
      method: HttpMethod.GET,
      endpoint: endpoint.generate(),
      next: params.next,
      previous: params.prev,
      suppressGlobalError: true,
    });
  }

  static async create(params: TaskCommentInput): Promise<TaskCommentInterface> {
    return this.callApi<TaskCommentInterface>({
      type: TodosModules.TaskComment,
      method: HttpMethod.POST,
      endpoint: new EndpointCreator({ endpoint: TodosModules.TaskComment }).generate(),
      input: params,
      suppressGlobalError: true,
    });
  }

  static async update(params: TaskCommentInput): Promise<TaskCommentInterface> {
    return this.callApi<TaskCommentInterface>({
      type: TodosModules.TaskComment,
      method: HttpMethod.PUT,
      endpoint: new EndpointCreator({ endpoint: TodosModules.TaskComment, id: params.id }).generate(),
      input: params,
      suppressGlobalError: true,
    });
  }

  static async delete(params: { id: string }): Promise<void> {
    await this.callApi({
      type: TodosModules.TaskComment,
      method: HttpMethod.DELETE,
      endpoint: new EndpointCreator({ endpoint: TodosModules.TaskComment, id: params.id }).generate(),
      suppressGlobalError: true,
    });
  }
}
