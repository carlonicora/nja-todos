import { afterEach, describe, expect, it } from "vitest";
import {
  assigneeMeta,
  entityDescriptorRegistry,
  entityTenancyRegistry,
  ownerMeta,
} from "@carlonicora/nestjs-neo4jsonapi";
import { buildTaskDescriptor } from "./task";
import type { TodosModuleConfig, TodosRelationshipConfig } from "../../config/todos.config";
import { TODOS_MODULE_IDS } from "../../../shared/todos.module.ids";

const projectMeta = { type: "projects", endpoint: "projects", nodeName: "project", labelName: "Project" };
const tagMeta = { type: "tags", endpoint: "tags", nodeName: "tag", labelName: "Tag" };
const orderMeta = { type: "orders", endpoint: "orders", nodeName: "order", labelName: "Order" };
const orders: TodosRelationshipConfig = {
  key: "orders",
  model: orderMeta,
  relationship: "RELATES_TO",
  direction: "out",
  cardinality: "many",
  access: "record",
};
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

  it("has no planned slot unless the timeline is on", () => {
    for (const config of [base, { ...base, timeline: false }]) {
      const { fieldNames } = buildTaskDescriptor(config);
      expect(fieldNames).toContain("dueDate");
      expect(fieldNames).not.toContain("startsAt");
      expect(fieldNames).not.toContain("endsAt");
    }
  });

  it("declares the fixed fields", () => {
    const descriptor = buildTaskDescriptor({ ...base, timeline: true });
    expect(descriptor.fields).toMatchObject({
      name: { type: "string", required: true, sortable: true },
      content: { type: "string", kind: { type: "richtext" } },
      priority: { type: "string", excludeFromSearch: true },
      dueDate: { type: "date", sortable: true },
      startsAt: { type: "datetime", sortable: true },
      endsAt: { type: "datetime", sortable: true },
      completed: { type: "boolean", default: false },
    });
    expect(descriptor.fieldDefaults).toEqual({ completed: false });
  });

  it("describes the two ends of the planned slot in the catalogue", () => {
    const { fields } = buildTaskDescriptor({ ...base, timeline: true, catalogue: { task: "T", comment: "C" } });
    expect(fields.startsAt.description).toMatch(/endsAt/);
    expect(fields.endsAt.description).toMatch(/startsAt/);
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

  it('refuses access "record" on a "one" link', () => {
    expect(() => buildTaskDescriptor({ ...base, relationships: [{ ...orders, cardinality: "one" }] })).toThrow(
      /access "record" needs cardinality "many"/,
    );
  });

  it('refuses access "record" on an immutable link', () => {
    expect(() => buildTaskDescriptor({ ...base, relationships: [{ ...orders, immutable: true }] })).toThrow(
      /access "record" cannot be immutable/,
    );
  });

  it("restricts content to the Task module", () => {
    expect(buildTaskDescriptor(base).fields.content.restrictedTo).toBe(TODOS_MODULE_IDS.Task);
  });

  it("refuses grantOnly without access", () => {
    expect(() =>
      buildTaskDescriptor({ ...base, relationships: [{ ...orders, access: undefined, grantOnly: true }] }),
    ).toThrow(/grantOnly needs access/);
  });

  it("refuses grantOnly with required, immutable, readOnly or dtoKey", () => {
    for (const extra of [{ required: true }, { immutable: true }, { readOnly: true }, { dtoKey: "orderList" }]) {
      const entry: TodosRelationshipConfig = { ...orders, access: "company", grantOnly: true, ...extra };
      expect(() => buildTaskDescriptor({ ...base, relationships: [entry] })).toThrow(
        new RegExp(`grantOnly cannot be combined with ${Object.keys(extra)[0]}`),
      );
    }
  });

  it("leaves a grantOnly link out of the descriptor's relationships", () => {
    const { relationships } = buildTaskDescriptor({
      ...base,
      relationships: [orders, { ...orders, key: "entries", direction: "in", grantOnly: true }],
    });
    expect(Object.keys(relationships)).toEqual(["owner", "assignee", "orders"]);
  });

  it('reads "many" links as lists', () => {
    const { relationships } = buildTaskDescriptor({
      ...base,
      relationships: [
        orders,
        { key: "project", model: projectMeta, relationship: "PART_OF", direction: "out", cardinality: "one" },
      ],
    });
    expect(relationships.orders.readAs).toBe("list");
    expect(relationships.project.readAs).toBeUndefined();
  });

  it("summarises and searches by name when the catalogue is set", () => {
    const { chat } = buildTaskDescriptor({ ...base, catalogue: { task: "T", comment: "C" } });
    expect(chat.summary({ id: "x" })).toBe("x");
    expect(chat.summary({ id: "x", name: "A" })).toBe("A");
    expect(chat.textSearchFields).toEqual(["name"]);
  });

  it("has no chat block without a catalogue", () => {
    expect(buildTaskDescriptor(base).chat).toBeUndefined();
  });

  it("reports hiddenLinks from the record column, false when the column is absent", () => {
    const { hiddenLinks } = buildTaskDescriptor(base).computed;
    const compute = (columns: Record<string, unknown>) =>
      hiddenLinks.compute({
        data: {},
        record: { has: (key: string) => key in columns, get: (key: string) => columns[key] },
        entityFactory: undefined,
        name: "task",
      });
    expect(hiddenLinks.meta).toBe(true);
    expect(compute({ task_hiddenLinks: true })).toBe(true);
    expect(compute({ task_hiddenLinks: false })).toBe(false);
    expect(compute({ task_hiddenLinks: null })).toBe(false);
    expect(compute({})).toBe(false);
  });
});
