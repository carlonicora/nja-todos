import { AbstractApiData, DataClassRegistry } from "@carlonicora/nextjs-jsonapi/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { configureTodos } from "../../config/todos.config";
import { Task } from "./Task";

vi.mock("@carlonicora/nextjs-jsonapi/core", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@carlonicora/nextjs-jsonapi/core")>();
  return { ...actual, Modules: { Task: { name: "tasks", model: class {} }, User: { name: "users", model: class {} } } };
});

class FakeEntity extends AbstractApiData {
  private _name?: string;
  get name() {
    return this._name ?? "";
  }
  rehydrate(d: any) {
    super.rehydrate(d);
    this._name = d.jsonApi.attributes?.name;
    return this;
  }
  createJsonApi() {
    return {};
  }
}

const campaigns = { name: "campaigns", model: FakeEntity };
const accounts = { name: "accounts", model: FakeEntity };
const users = { name: "users", model: FakeEntity };

const hydrated = (
  attributes: Record<string, unknown>,
  relationships: Record<string, unknown> = {},
  included: any[] = [],
) => ({ jsonApi: { type: "tasks", id: "t1", attributes, relationships }, included }) as any;

const rehydrate = (
  attributes: Record<string, unknown>,
  relationships: Record<string, unknown> = {},
  included: any[] = [],
) => new Task().rehydrate(hydrated(attributes, relationships, included));

describe("Task", () => {
  beforeEach(() => {
    vi.stubGlobal(Symbol.for("nja-todos.config") as unknown as string, undefined);
    DataClassRegistry.registerObjectClass(campaigns as any, FakeEntity);
    DataClassRegistry.registerObjectClass(accounts as any, FakeEntity);
    DataClassRegistry.registerObjectClass(users as any, FakeEntity);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    DataClassRegistry.clear();
  });

  describe("no configured relationships", () => {
    beforeEach(() => {
      configureTodos({ relationships: [] });
    });

    it("rehydrate reads the fixed fields", () => {
      const task = rehydrate(
        {
          name: "Print handouts",
          content: JSON.stringify([{ type: "paragraph" }]),
          priority: "high",
          dueDate: "2026-11-28",
          completed: true,
        },
        { owner: { data: { type: "users", id: "u1" } }, assignee: { data: { type: "users", id: "u2" } } },
        [
          { type: "users", id: "u1", attributes: { name: "Ann" } },
          { type: "users", id: "u2", attributes: { name: "Bob" } },
        ],
      );
      expect(task.name).toBe("Print handouts");
      expect(task.content).toEqual([{ type: "paragraph" }]);
      expect(task.priority).toBe("high");
      expect(task.dueDate).toBeInstanceOf(Date);
      expect(task.dueDate!.toISOString().slice(0, 10)).toBe("2026-11-28");
      expect(task.completed).toBe(true);
      expect(task.creator!.id).toBe("u1");
      expect(task.assignee!.id).toBe("u2");
    });

    it("rehydrate leaves absent values undefined", () => {
      const task = rehydrate({ name: "x" });
      // Rich text defaults to an empty blocks array (references/frontend/06-blocknote.md § "Model").
      expect(task.content).toEqual([]);
      expect(task.priority).toBeUndefined();
      expect(task.dueDate).toBeUndefined();
      expect(task.completed).toBe(false);
      expect(task.creator).toBeUndefined();
      expect(task.assignee).toBeUndefined();
      expect(task.related("campaign")).toBeUndefined();
      expect(task.relatedMany("campaign")).toEqual([]);
    });

    it("rehydrates a plain-text note", () => {
      const task = rehydrate({ name: "x", content: 'Chiamare "Rossi"' });
      expect(task.content).toEqual([
        { type: "paragraph", content: [{ type: "text", text: 'Chiamare "Rossi"', styles: {} }] },
      ]);
    });

    it("reads hasHiddenLinks from meta, false when absent", () => {
      const withMeta = (meta?: Record<string, unknown>) =>
        new Task().rehydrate({ jsonApi: { type: "tasks", id: "t1", attributes: {}, meta }, included: [] } as any);
      expect(withMeta({ hiddenLinks: true }).hasHiddenLinks).toBe(true);
      expect(withMeta({ hiddenLinks: false }).hasHiddenLinks).toBe(false);
      expect(withMeta({}).hasHiddenLinks).toBe(false);
      expect(withMeta().hasHiddenLinks).toBe(false);
    });

    it("createJsonApi sends only the attributes it is given", () => {
      const json = new Task().createJsonApi({ id: "t1", name: "Call" });
      expect(json.data.type).toBe("tasks");
      expect(json.data.id).toBe("t1");
      expect(json.data.attributes).toEqual({ name: "Call" });
      expect(json.data.relationships).toEqual({});
    });

    it("dueDate null is written as null", () => {
      const json = new Task().createJsonApi({ id: "t1", dueDate: null });
      expect(json.data.attributes).toHaveProperty("dueDate", null);
    });

    it("dueDate omitted is not sent", () => {
      const json = new Task().createJsonApi({ id: "t1" });
      expect(json.data.attributes).not.toHaveProperty("dueDate");
    });

    it("dueDate is written as the local calendar date", () => {
      const json = new Task().createJsonApi({ id: "t1", dueDate: new Date(2026, 10, 26) });
      expect(json.data.attributes.dueDate).toBe("2026-11-26");
    });

    it("rehydrate reads the slot as dates", () => {
      const task = rehydrate({
        name: "x",
        startsAt: "2026-12-07T09:00:00.000Z",
        endsAt: "2026-12-07T10:00:00.000Z",
      });
      expect(task.startsAt).toBeInstanceOf(Date);
      expect(task.startsAt!.toISOString()).toBe("2026-12-07T09:00:00.000Z");
      expect(task.endsAt).toBeInstanceOf(Date);
      expect(task.endsAt!.toISOString()).toBe("2026-12-07T10:00:00.000Z");
    });

    it("rehydrate leaves an absent slot undefined", () => {
      const task = rehydrate({ name: "x" });
      expect(task.startsAt).toBeUndefined();
      expect(task.endsAt).toBeUndefined();
    });

    it("the slot is written as ISO strings", () => {
      const json = new Task().createJsonApi({
        id: "t1",
        startsAt: new Date("2026-12-07T09:00:00.000Z"),
        endsAt: new Date("2026-12-07T10:00:00.000Z"),
      });
      expect(json.data.attributes).toEqual({
        startsAt: "2026-12-07T09:00:00.000Z",
        endsAt: "2026-12-07T10:00:00.000Z",
      });
    });

    it("a null slot is written as null", () => {
      const json = new Task().createJsonApi({ id: "t1", startsAt: null, endsAt: null });
      expect(json.data.attributes).toEqual({ startsAt: null, endsAt: null });
    });

    it("an omitted slot is not sent", () => {
      const json = new Task().createJsonApi({ id: "t1", name: "x" });
      expect(json.data.attributes).not.toHaveProperty("startsAt");
      expect(json.data.attributes).not.toHaveProperty("endsAt");
    });

    it("priority null is written as null", () => {
      const json = new Task().createJsonApi({ id: "t1", priority: null });
      expect(json.data.attributes.priority).toBeNull();
    });

    it("priority high is written", () => {
      const json = new Task().createJsonApi({ id: "t1", priority: "high" as any });
      expect(json.data.attributes.priority).toBe("high");
    });

    it("content is written as a JSON string", () => {
      const json = new Task().createJsonApi({ id: "t1", content: [{ type: "paragraph" }] });
      expect(json.data.attributes.content).toBe(JSON.stringify([{ type: "paragraph" }]));
    });

    it("completed is written when given", () => {
      const json = new Task().createJsonApi({ id: "t1", completed: false });
      expect(json.data.attributes).toEqual({ completed: false });
    });

    it("assigneeId becomes the assignee relationship", () => {
      const json = new Task().createJsonApi({ id: "t1", assigneeId: "u2" });
      expect(json.data.relationships.assignee).toEqual({ data: { type: "users", id: "u2" } });
    });
  });

  describe("one relationship", () => {
    beforeEach(() => {
      configureTodos({
        relationships: [
          { key: "campaign", module: () => campaigns as any, cardinality: "one", required: true, immutable: true },
        ],
      });
    });

    it("rehydrate reads the configured relationship", () => {
      const task = rehydrate({ name: "x" }, { campaign: { data: { type: "campaigns", id: "c1" } } }, [
        { type: "campaigns", id: "c1", attributes: { name: "Eclipse" } },
      ]);
      expect(task.related("campaign")!.id).toBe("c1");
      expect((task.related("campaign") as any).name).toBe("Eclipse");
      expect(task.relatedMany("campaign").map((e) => e.id)).toEqual(["c1"]);
    });

    it("createJsonApi writes the configured relationship", () => {
      const json = new Task().createJsonApi({ id: "t1", related: { campaign: "c1" } });
      expect(json.data.relationships.campaign).toEqual({ data: { type: "campaigns", id: "c1" } });
    });

    it("a relationship left out of related is not written", () => {
      const json = new Task().createJsonApi({ id: "t1", name: "x" });
      expect(json.data.relationships).not.toHaveProperty("campaign");
    });
  });

  describe("many, with dtoKey and a read-only one", () => {
    beforeEach(() => {
      configureTodos({
        relationships: [
          { key: "accounts", module: () => accounts as any, cardinality: "many", dtoKey: "account" },
          { key: "source", module: () => campaigns as any, cardinality: "one", readOnly: true },
        ],
      });
    });

    it("many relationship is written under its dtoKey as an array", () => {
      const json = new Task().createJsonApi({ id: "t1", related: { accounts: ["a1", "a2"] } });
      expect(json.data.relationships.account).toEqual({
        data: [
          { type: "accounts", id: "a1" },
          { type: "accounts", id: "a2" },
        ],
      });
      expect(json.data.relationships.accounts).toBeUndefined();
    });

    it("an empty many relationship is written as an empty array", () => {
      const json = new Task().createJsonApi({ id: "t1", related: { accounts: [] } });
      expect(json.data.relationships.account).toEqual({ data: [] });
    });

    it("a read-only relationship is never written", () => {
      const json = new Task().createJsonApi({ id: "t1", related: { source: "c9" } });
      expect(json.data.relationships.source).toBeUndefined();
    });

    it("rehydrate reads a many relationship by its key", () => {
      const task = rehydrate(
        { name: "x" },
        {
          accounts: {
            data: [
              { type: "accounts", id: "a1" },
              { type: "accounts", id: "a2" },
            ],
          },
        },
        [
          { type: "accounts", id: "a1", attributes: { name: "A1" } },
          { type: "accounts", id: "a2", attributes: { name: "A2" } },
        ],
      );
      expect(task.relatedMany("accounts").map((e) => e.id)).toEqual(["a1", "a2"]);
      expect(task.related("accounts")!.id).toBe("a1");
    });
  });
});
