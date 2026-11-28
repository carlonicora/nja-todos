import type { ApiDataInterface } from "@carlonicora/nextjs-jsonapi/core";

export interface ProjectInterface extends ApiDataInterface {
  get name(): string;
}
