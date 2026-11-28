import type { ProjectInterface } from "./ProjectInterface";

export declare class ProjectService {
  static findMany(params: Record<string, unknown>): Promise<ProjectInterface[]>;
}
