import { afterEach, describe, expect, it } from "vitest";
import {
  assigneeMeta,
  entityDescriptorRegistry,
  entityTenancyRegistry,
  ownerMeta,
} from "@carlonicora/nestjs-neo4jsonapi";
import { buildTaskDescriptor } from "./task";
import type { TodosModuleConfig } from "../../config/todos.config";

const projectMeta = { type: "projects", endpoint: "projects", nodeName: "project", labelName: "Project" };
const tagMeta = { type: "tags", endpoint: "tags", nodeName: "tag", labelName: "Tag" };
const base: TodosModuleConfig = { relationships: [], taskPath: () => "/x" };

describe("buildTaskDescriptor", () => {
  afterEach(() => {
    entityTenancyRegistry.unregister("Task");
    entityTenancyRegistry.unregister("Project");
    entityTenancyRegistry.unregister("Tag");
    entityDescriptorRegistry.unregister("tasks");
  });

  it("with isProjection, builds another view of Task that registers neither the label nor the type", () => {
    // An app that builds a second copy only so a tool can read it (generate-rbac-paths) must not
    // let that copy decide what a relationship write to Task is checked against.
    const descriptor = buildTaskDescriptor(base, { isProjection: true });
    expect(descriptor.isProjection).toBe(true);
    expect(entityTenancyRegistry.get("Task")).toBeUndefined();
    expect(entityDescriptorRegistry.get("tasks")).toBeUndefined();
  });

  it("without options, owns Task: it registers the label", () => {
    buildTaskDescriptor(base);
    expect(entityTenancyRegistry.get("Task")).toBeDefined();
  });

  it("declares the fixed fields", () => {
    const descriptor = buildTaskDescriptor(base);
    expect(descriptor.fields).toMatchObject({
      name: { type: "string", required: true, sortable: true },
      content: { type: "string", kind: { type: "richtext" } },
      priority: { type: "string", excludeFromSearch: true },
      dueDate: { type: "date", sortable: true },
      completed: { type: "boolean", default: false },
    });
    expect(descriptor.fieldDefaults).toEqual({ completed: false });
  });

  it("declares owner and assignee as optional user links", () => {
    const { relationships } = buildTaskDescriptor(base);
    expect(relationships.owner).toMatchObject({
      model: ownerMeta,
      direction: "out",
      relationship: "CREATED_BY",
      cardinality: "one",
      required: false,
      contextKey: "userId",
      immutable: true,
    });
    expect(relationships.assignee).toMatchObject({
      model: assigneeMeta,
      direction: "out",
      relationship: "ASSIGNED_TO",
      cardinality: "one",
      required: false,
      dtoKey: "assignee",
    });
  });

  it("adds one relationship per configured entry, optional ones required: false", () => {
    const { relationships } = buildTaskDescriptor({
      ...base,
      relationships: [
        {
          key: "project",
          model: projectMeta,
          relationship: "PART_OF",
          direction: "out",
          cardinality: "one",
          required: true,
          immutable: true,
        },
        {
          key: "tags",
          model: tagMeta,
          relationship: "TAGGED",
          direction: "out",
          cardinality: "many",
          dtoKey: "tagList",
        },
      ],
    });
    expect(relationships.project).toMatchObject({ required: true, immutable: true, relationship: "PART_OF" });
    expect(relationships.tags.required).toBe(false);
    expect(relationships.tags.dtoKey).toBe("tagList");
  });

  it("refuses a reserved, duplicated or colliding key", () => {
    for (const key of ["owner", "assignee", "company"]) {
      expect(() =>
        buildTaskDescriptor({
          ...base,
          relationships: [{ key, model: projectMeta, relationship: "PART_OF", direction: "out", cardinality: "one" }],
        }),
      ).toThrow(new RegExp(`nja-todos: relationship key "${key}" is reserved`));
    }
    expect(() =>
      buildTaskDescriptor({
        ...base,
        relationships: [
          { key: "project", model: projectMeta, relationship: "PART_OF", direction: "out", cardinality: "one" },
          { key: "project", model: projectMeta, relationship: "PART_OF", direction: "out", cardinality: "one" },
        ],
      }),
    ).toThrow(/duplicated/);
    expect(() =>
      buildTaskDescriptor({
        ...base,
        relationships: [
          {
            key: "member",
            model: { type: "users", endpoint: "users", nodeName: "user", labelName: "User" },
            relationship: "FOR",
            direction: "out",
            cardinality: "one",
          },
        ],
      }),
    ).toThrow(/users/);
    expect(() =>
      buildTaskDescriptor({
        ...base,
        relationships: [
          {
            key: "project",
            model: projectMeta,
            relationship: "PART_OF",
            direction: "out",
            cardinality: "one",
            readOnly: true,
            immutable: true,
          },
        ],
      }),
    ).toThrow(/readOnly and immutable/);
  });

  it("has no description unless catalogue is given", () => {
    expect(buildTaskDescriptor(base).description).toBeUndefined();
    entityDescriptorRegistry.unregister("tasks");
    entityTenancyRegistry.unregister("Task");
    expect(buildTaskDescriptor({ ...base, catalogue: { task: "T", comment: "C" } }).description).toBe("T");
  });
});
