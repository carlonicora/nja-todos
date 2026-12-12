import { afterEach, describe, expect, it } from "vitest";
import { entityDescriptorRegistry, entityTenancyRegistry, ownerMeta } from "@carlonicora/nestjs-neo4jsonapi";
import { buildTaskCommentDescriptor } from "./taskcomment";
import { taskMeta } from "../../task/entities/task.meta";
import type { TodosModuleConfig } from "../../config/todos.config";

const base: TodosModuleConfig = { relationships: [], taskPath: () => "/x" };

describe("buildTaskCommentDescriptor", () => {
  afterEach(() => {
    entityTenancyRegistry.unregister("TaskComment");
    entityDescriptorRegistry.unregister("taskcomments");
  });

  it("with isProjection, builds another view of TaskComment that registers neither the label nor the type", () => {
    const descriptor = buildTaskCommentDescriptor(base, { isProjection: true });
    expect(descriptor.isProjection).toBe(true);
    expect(entityTenancyRegistry.get("TaskComment")).toBeUndefined();
    expect(entityDescriptorRegistry.get("taskcomments")).toBeUndefined();
  });

  it("without options, owns TaskComment: it registers the label", () => {
    buildTaskCommentDescriptor(base);
    expect(entityTenancyRegistry.get("TaskComment")).toBeDefined();
  });

  it("declares the rich-text content with no fulltext index", () => {
    const descriptor = buildTaskCommentDescriptor(base);
    expect(descriptor.fields).toMatchObject({
      content: { type: "string", required: true, kind: { type: "richtext" }, excludeFromSearch: true },
    });
    expect(descriptor.indexes ?? []).toEqual([]);
  });

  it("declares the author as an optional user link", () => {
    expect(buildTaskCommentDescriptor(base).relationships.owner).toMatchObject({
      model: ownerMeta,
      direction: "out",
      relationship: "AUTHORED_BY",
      cardinality: "one",
      required: false,
      contextKey: "userId",
      immutable: true,
    });
  });

  it("declares the task the comment belongs to", () => {
    expect(buildTaskCommentDescriptor(base).relationships.task).toMatchObject({
      model: taskMeta,
      direction: "in",
      relationship: "HAS_COMMENT",
      cardinality: "one",
      required: true,
      immutable: true,
    });
  });

  it("has no description unless catalogue is given", () => {
    expect(buildTaskCommentDescriptor(base).description).toBeUndefined();
    entityDescriptorRegistry.unregister("taskcomments");
    entityTenancyRegistry.unregister("TaskComment");
    expect(buildTaskCommentDescriptor({ ...base, catalogue: { task: "T", comment: "C" } }).description).toBe("C");
  });
});
