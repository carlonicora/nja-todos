import type { ApiDataInterface, UserInterface } from "@carlonicora/nextjs-jsonapi/core";

export type TaskCommentInput = {
  id: string;
  content?: any;
  /** The task the comment belongs to: required on create and on update (PUT names its task). */
  taskId?: string;
};

export interface TaskCommentInterface extends ApiDataInterface {
  get content(): any;
  get owner(): UserInterface | undefined;
}
