import "reflect-metadata";
import { plainToInstance } from "class-transformer";
import { validate, validateSync } from "class-validator";
import { describe, expect, it } from "vitest";
import type { TodosModuleConfig } from "../../config/todos.config";
import { buildTaskDtos } from "./task.dtos";

const projectMeta = { type: "projects", endpoint: "projects", nodeName: "project", labelName: "Project" };
const tagMeta = { type: "tags", endpoint: "tags", nodeName: "tag", labelName: "Tag" };
const sourceMeta = { type: "sources", endpoint: "sources", nodeName: "source", labelName: "Source" };

const config: TodosModuleConfig = {
  taskPath: () => "/x",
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
    { key: "tags", model: tagMeta, relationship: "TAGGED", direction: "out", cardinality: "many", dtoKey: "tagList" },
    {
      key: "source",
      model: sourceMeta,
      relationship: "DERIVED_FROM",
      direction: "out",
      cardinality: "one",
      readOnly: true,
    },
  ],
};

const P = "8f3c1b8e-6a1d-4b8a-9c2e-1f0a2b3c4d5e";
const U = "0b7a4c6e-2d1f-4e3a-8b9c-5d6e7f8a9b0c";

const check = async (Cls: any, body: any) => validate(plainToInstance(Cls, body) as object, { whitelist: true });
const strip = (Cls: any, body: any): any => {
  const i = plainToInstance(Cls, body) as object;
  validateSync(i, { whitelist: true });
  return i;
};

const ok = () => ({
  data: {
    type: "tasks",
    id: P,
    attributes: { name: "Print the handouts" } as Record<string, any>,
    relationships: { project: { data: { type: "projects", id: P } } } as Record<string, any>,
  },
});
const withAttr = (attrs: Record<string, any>) => {
  const b = ok();
  b.data.attributes = { ...b.data.attributes, ...attrs };
  return b;
};
const withRel = (rels: Record<string, any>) => {
  const b = ok();
  b.data.relationships = { ...b.data.relationships, ...rels };
  return b;
};

describe("buildTaskDtos", () => {
  const { TaskPostDTO, TaskPutDTO, TaskPatchDTO, TaskRelationshipsPatchDTO } = buildTaskDtos(config);

  describe("the planned slot", () => {
    it.each([
      ["TaskPostDTO", TaskPostDTO],
      ["TaskPutDTO", TaskPutDTO],
      ["TaskPatchDTO", TaskPatchDTO],
    ])("%s keeps startsAt and endsAt and validates them as dates", async (_name, Cls) => {
      for (const field of ["startsAt", "endsAt"]) {
        const valid = withAttr({ [field]: "2026-12-07T09:00:00.000Z" });
        expect(await check(Cls, valid)).toHaveLength(0);
        expect(strip(Cls, valid).data.attributes[field]).toBe("2026-12-07T09:00:00.000Z");
        expect((await check(Cls, withAttr({ [field]: "tomorrow" }))).length).toBeGreaterThan(0);
      }
    });

    it("PATCH lets null clear either end", async () => {
      expect(await check(TaskPatchDTO, withAttr({ startsAt: null }))).toHaveLength(0);
      expect(await check(TaskPatchDTO, withAttr({ endsAt: null }))).toHaveLength(0);
    });
  });

  describe("TaskPostDTO", () => {
    it("accepts a valid body", async () => {
      expect(await check(TaskPostDTO, ok())).toHaveLength(0);
    });

    it("validates priority", async () => {
      for (const priority of ["high", "medium", "low", null]) {
        expect(await check(TaskPostDTO, withAttr({ priority }))).toHaveLength(0);
      }
      expect((await check(TaskPostDTO, withAttr({ priority: "urgent" }))).length).toBeGreaterThan(0);
    });

    it("validates dueDate", async () => {
      expect(await check(TaskPostDTO, withAttr({ dueDate: "2026-11-28" }))).toHaveLength(0);
      expect(await check(TaskPostDTO, withAttr({ dueDate: null }))).toHaveLength(0);
      expect((await check(TaskPostDTO, withAttr({ dueDate: "tomorrow" }))).length).toBeGreaterThan(0);
    });

    it("requires a name", async () => {
      const missing = ok();
      delete missing.data.attributes.name;
      expect((await check(TaskPostDTO, missing)).length).toBeGreaterThan(0);
      expect((await check(TaskPostDTO, withAttr({ name: "" }))).length).toBeGreaterThan(0);
      expect((await check(TaskPostDTO, withAttr({ name: null }))).length).toBeGreaterThan(0);
    });

    it("validates the required project link", async () => {
      const missing = ok();
      delete missing.data.relationships.project;
      expect((await check(TaskPostDTO, missing)).length).toBeGreaterThan(0);
      expect(
        (await check(TaskPostDTO, withRel({ project: { data: { type: "campaigns", id: P } } }))).length,
      ).toBeGreaterThan(0);
      expect(
        (await check(TaskPostDTO, withRel({ project: { data: { type: "projects", id: "abc" } } }))).length,
      ).toBeGreaterThan(0);
    });

    it("validates the data type", async () => {
      const b = ok();
      b.data.type = "clues";
      expect((await check(TaskPostDTO, b)).length).toBeGreaterThan(0);
    });

    it("validates the assignee", async () => {
      expect(await check(TaskPostDTO, withRel({ assignee: { data: { type: "users", id: U } } }))).toHaveLength(0);
      expect(
        (await check(TaskPostDTO, withRel({ assignee: { data: { type: "owners", id: U } } }))).length,
      ).toBeGreaterThan(0);
    });

    it("validates a many link under its dtoKey", async () => {
      expect(await check(TaskPostDTO, withRel({ tagList: { data: [{ type: "tags", id: P }] } }))).toHaveLength(0);
      expect(
        (await check(TaskPostDTO, withRel({ tagList: { data: [{ type: "tags", id: "x" }] } }))).length,
      ).toBeGreaterThan(0);
    });

    it("strips a readOnly link", () => {
      const instance = strip(TaskPostDTO, withRel({ source: { data: { type: "sources", id: P } } }));
      expect(instance.data.relationships.source).toBeUndefined();
    });
  });

  describe("TaskPutDTO", () => {
    it("requires and keeps the required immutable link, as POST", async () => {
      const b = ok();
      delete b.data.relationships.project;
      expect((await check(TaskPutDTO, b)).length).toBeGreaterThan(0);
      expect(await check(TaskPutDTO, ok())).toHaveLength(0);
      const instance = strip(TaskPutDTO, ok());
      expect(instance.data.relationships.project.data.id).toBe(P);
    });

    it("validates the immutable link's type", async () => {
      expect(
        (await check(TaskPutDTO, withRel({ project: { data: { type: "campaigns", id: P } } }))).length,
      ).toBeGreaterThan(0);
    });

    it("strips a readOnly link", () => {
      const instance = strip(TaskPutDTO, withRel({ source: { data: { type: "sources", id: P } } }));
      expect(instance.data.relationships.source).toBeUndefined();
    });

    it("requires a name", async () => {
      const b = ok();
      delete b.data.attributes.name;
      expect((await check(TaskPutDTO, b)).length).toBeGreaterThan(0);
    });
  });

  describe("TaskPatchDTO", () => {
    const patch = (attributes: Record<string, any>) => ({ data: { type: "tasks", id: P, attributes } });

    it("accepts partial attributes and nulls for clearable ones", async () => {
      expect(await check(TaskPatchDTO, patch({ completed: true }))).toHaveLength(0);
      expect(await check(TaskPatchDTO, patch({ priority: null }))).toHaveLength(0);
      expect(await check(TaskPatchDTO, patch({ dueDate: null }))).toHaveLength(0);
      expect(await check(TaskPatchDTO, patch({ content: null }))).toHaveLength(0);
    });

    it("refuses an empty name and a non-boolean completed", async () => {
      for (const attrs of [{ name: null }, { name: "" }, { completed: "yes" }, { completed: null }]) {
        expect((await check(TaskPatchDTO, patch(attrs))).length).toBeGreaterThan(0);
      }
    });

    it("has no relationships", () => {
      const instance = strip(TaskPatchDTO, {
        data: { type: "tasks", id: P, attributes: { name: "A" }, relationships: { tagList: { data: [] } } },
      });
      expect(instance.data.relationships).toBeUndefined();
    });
  });

  describe("TaskRelationshipsPatchDTO", () => {
    const rel = (relationships: Record<string, any>) => ({ data: { type: "tasks", id: P, relationships } });

    it("makes every relationship optional, the required immutable one included", async () => {
      expect(
        await check(TaskRelationshipsPatchDTO, rel({ project: { data: { type: "projects", id: P } } })),
      ).toHaveLength(0);
      expect(await check(TaskRelationshipsPatchDTO, rel({ tagList: { data: [] } }))).toHaveLength(0);
    });

    it("still validates a link that is sent", async () => {
      expect(
        (await check(TaskRelationshipsPatchDTO, rel({ project: { data: { type: "tags", id: P } } }))).length,
      ).toBeGreaterThan(0);
    });

    it("keeps a required link required on POST", async () => {
      const b = ok();
      delete b.data.relationships.project;
      expect((await check(TaskPostDTO, b)).length).toBeGreaterThan(0);
    });

    it("accepts an empty many link", async () => {
      expect(
        await check(
          TaskRelationshipsPatchDTO,
          rel({ project: { data: { type: "projects", id: P } }, tagList: { data: [] } }),
        ),
      ).toHaveLength(0);
    });

    it("strips source and assignee", () => {
      const instance = strip(
        TaskRelationshipsPatchDTO,
        rel({
          project: { data: { type: "projects", id: P } },
          source: { data: { type: "sources", id: P } },
          assignee: { data: { type: "users", id: U } },
        }),
      );
      expect(instance.data.relationships.source).toBeUndefined();
      expect(instance.data.relationships.assignee).toBeUndefined();
    });
  });

  it("has no property for a grantOnly link", () => {
    const logMeta = { type: "logs", endpoint: "logs", nodeName: "log", labelName: "Log" };
    const dtos = buildTaskDtos({
      ...config,
      relationships: [
        ...config.relationships,
        {
          key: "logs",
          model: logMeta,
          relationship: "FOR_TASK",
          direction: "in",
          cardinality: "many",
          access: "record",
          grantOnly: true,
        },
      ],
    });
    const logs = { data: [{ type: "logs", id: P }] };
    for (const Cls of [dtos.TaskPostDTO, dtos.TaskPutDTO, dtos.TaskRelationshipsPatchDTO]) {
      const instance = strip(Cls, withRel({ logs }));
      expect(instance.data.relationships.logs).toBeUndefined();
      expect(instance.data.relationships.project).toBeDefined();
    }
  });

  it("with no configured relationships, a POST needs no relationships", async () => {
    const { TaskPostDTO: Post } = buildTaskDtos({ relationships: [], taskPath: () => "/x" });
    expect(await check(Post, { data: { type: "tasks", id: P, attributes: { name: "A" } } })).toHaveLength(0);
  });
});
