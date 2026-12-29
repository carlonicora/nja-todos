import {
  AbstractApiData,
  formatLocalDate,
  Modules,
  type ApiDataInterface,
  type JsonApiHydratedDataInterface,
  type UserInterface,
} from "@carlonicora/nextjs-jsonapi/core";
import type { TaskPriority } from "../../../shared/task.priority";
import { getTodosConfig } from "../../config/todos.config";
import { TodosModules } from "../../todos.modules";
import { parseRichText } from "../../utils/parseRichText";
import type { TaskInput, TaskInterface } from "./TaskInterface";

export class Task extends AbstractApiData implements TaskInterface {
  private _name?: string;
  private _content?: any;
  private _priority?: TaskPriority;
  private _dueDate?: Date;
  private _startsAt?: Date;
  private _endsAt?: Date;
  private _completed?: boolean;
  private _creator?: UserInterface;
  private _assignee?: UserInterface;
  private _hasHiddenLinks: boolean = false;
  private _related: Record<string, ApiDataInterface | ApiDataInterface[] | undefined> = {};

  get name(): string {
    return this._name ?? "";
  }

  get content(): any {
    return this._content ?? [];
  }

  get priority(): TaskPriority | undefined {
    return this._priority;
  }

  get dueDate(): Date | undefined {
    return this._dueDate;
  }

  get startsAt(): Date | undefined {
    return this._startsAt;
  }

  get endsAt(): Date | undefined {
    return this._endsAt;
  }

  get completed(): boolean {
    return this._completed ?? false;
  }

  get creator(): UserInterface | undefined {
    return this._creator;
  }

  get assignee(): UserInterface | undefined {
    return this._assignee;
  }

  get hasHiddenLinks(): boolean {
    return this._hasHiddenLinks;
  }

  related<T extends ApiDataInterface = ApiDataInterface>(key: string): T | undefined {
    const value = this._related[key];
    return (Array.isArray(value) ? value[0] : value) as T | undefined;
  }

  relatedMany<T extends ApiDataInterface = ApiDataInterface>(key: string): T[] {
    const value = this._related[key];
    if (value === undefined) return [];
    return (Array.isArray(value) ? value : [value]) as T[];
  }

  rehydrate(data: JsonApiHydratedDataInterface): this {
    super.rehydrate(data);

    const attributes = data.jsonApi.attributes ?? {};
    this._name = attributes.name;
    this._content = parseRichText(attributes.content);
    this._priority = attributes.priority ?? undefined;
    this._dueDate = attributes.dueDate ? new Date(attributes.dueDate) : undefined;
    this._startsAt = attributes.startsAt ? new Date(attributes.startsAt) : undefined;
    this._endsAt = attributes.endsAt ? new Date(attributes.endsAt) : undefined;
    this._completed = attributes.completed ?? false;

    this._hasHiddenLinks = data.jsonApi.meta?.hiddenLinks === true;

    this._creator = this._readIncluded(data, "owner", Modules.User) as UserInterface | undefined;
    this._assignee = this._readIncluded(data, "assignee", Modules.User) as UserInterface | undefined;

    this._related = {};
    for (const relationship of getTodosConfig().relationships)
      this._related[relationship.key] = this._readIncluded(data, relationship.key, relationship.module());

    return this;
  }

  createJsonApi(data: TaskInput) {
    const response: any = {
      data: { type: TodosModules.Task.name, id: data.id, attributes: {}, meta: {}, relationships: {} },
      included: [],
    };

    if (data.name !== undefined) response.data.attributes.name = data.name;
    if (data.content !== undefined) response.data.attributes.content = JSON.stringify(data.content);
    if (data.priority !== undefined) response.data.attributes.priority = data.priority;
    if (data.dueDate !== undefined)
      response.data.attributes.dueDate = data.dueDate === null ? null : formatLocalDate(data.dueDate);
    if (data.startsAt !== undefined)
      response.data.attributes.startsAt = data.startsAt === null ? null : data.startsAt.toISOString();
    if (data.endsAt !== undefined)
      response.data.attributes.endsAt = data.endsAt === null ? null : data.endsAt.toISOString();
    if (data.completed !== undefined) response.data.attributes.completed = data.completed;

    if (data.assigneeId !== undefined)
      response.data.relationships.assignee = { data: { type: Modules.User.name, id: data.assigneeId } };

    for (const relationship of getTodosConfig().relationships) {
      if (relationship.readOnly) continue;
      const value = data.related?.[relationship.key];
      if (value === undefined) continue;
      const type = relationship.module().name;
      const ids = Array.isArray(value) ? value : [value];
      response.data.relationships[relationship.dtoKey ?? relationship.key] =
        relationship.cardinality === "many"
          ? { data: ids.map((id) => ({ type, id })) }
          : { data: { type, id: ids[0] } };
    }

    return response;
  }
}
