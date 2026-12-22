import {
  AbstractApiData,
  Modules,
  type JsonApiHydratedDataInterface,
  type UserInterface,
} from "@carlonicora/nextjs-jsonapi/core";
import { TodosModules } from "../../todos.modules";
import { parseRichText } from "../../utils/parseRichText";
import type { TaskCommentInput, TaskCommentInterface } from "./TaskCommentInterface";

export class TaskComment extends AbstractApiData implements TaskCommentInterface {
  private _content?: any;
  private _owner?: UserInterface;

  get content(): any {
    return this._content ?? [];
  }

  get owner(): UserInterface | undefined {
    return this._owner;
  }

  rehydrate(data: JsonApiHydratedDataInterface): this {
    super.rehydrate(data);

    const attributes = data.jsonApi.attributes ?? {};
    this._content = parseRichText(attributes.content);

    this._owner = this._readIncluded(data, "owner", Modules.User) as UserInterface | undefined;

    return this;
  }

  createJsonApi(data: TaskCommentInput) {
    const response: any = {
      data: { type: TodosModules.TaskComment.name, id: data.id, attributes: {}, meta: {}, relationships: {} },
      included: [],
    };

    if (data.content !== undefined) response.data.attributes.content = JSON.stringify(data.content);

    if (data.taskId !== undefined)
      response.data.relationships.task = { data: { type: TodosModules.Task.name, id: data.taskId } };

    return response;
  }
}
