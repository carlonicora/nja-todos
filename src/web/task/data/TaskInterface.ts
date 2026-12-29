import type { ApiDataInterface, UserInterface } from "@carlonicora/nextjs-jsonapi/core";
import type { TaskPriority } from "../../../shared/task.priority";

export type TaskInput = {
  id: string;
  name?: string;
  content?: any;
  priority?: TaskPriority | null;
  dueDate?: Date | null;
  startsAt?: Date | null;
  endsAt?: Date | null;
  completed?: boolean;
  assigneeId?: string;
  /** Linked record ids, by relationship key. */
  related?: Record<string, string | string[] | undefined>;
};

/** A record a task links to (campaign, account, …): the app's model, of which the task only reads the name. */
export type TaskLinkedEntity = ApiDataInterface & { readonly name?: string };

export interface TaskInterface extends ApiDataInterface {
  get name(): string;
  get content(): any;
  get priority(): TaskPriority | undefined;
  get dueDate(): Date | undefined;
  get startsAt(): Date | undefined;
  get endsAt(): Date | undefined;
  get completed(): boolean;
  get creator(): UserInterface | undefined;
  get assignee(): UserInterface | undefined;
  /** True when the task also has links to records this user cannot see. */
  get hasHiddenLinks(): boolean;
  related<T extends ApiDataInterface = ApiDataInterface>(key: string): T | undefined;
  relatedMany<T extends ApiDataInterface = ApiDataInterface>(key: string): T[];
}
