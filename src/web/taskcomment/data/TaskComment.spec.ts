import { AbstractApiData, DataClassRegistry } from "@carlonicora/nextjs-jsonapi/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TaskComment } from "./TaskComment";

vi.mock("@carlonicora/nextjs-jsonapi/core", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@carlonicora/nextjs-jsonapi/core")>();
  return {
    ...actual,
    Modules: { Task: { name: "tasks" }, TaskComment: { name: "taskcomments" }, User: { name: "users" } },
  };
});

class FakeUser extends AbstractApiData {
  rehydrate(d: any) {
    super.rehydrate(d);
    return this;
  }
  createJsonApi() {
    return {};
  }
}

const users = { name: "users", model: FakeUser };

describe("TaskComment", () => {
  beforeEach(() => {
    DataClassRegistry.registerObjectClass(users as any, FakeUser);
  });

  afterEach(() => {
    DataClassRegistry.clear();
  });

  it("rehydrate parses the content and reads the author", () => {
    const comment = new TaskComment().rehydrate({
      jsonApi: {
        type: "taskcomments",
        id: "k1",
        attributes: { content: JSON.stringify([{ type: "paragraph" }]) },
        relationships: { owner: { data: { type: "users", id: "u1" } } },
      },
      included: [{ type: "users", id: "u1", attributes: {} }],
    } as any);
    expect(comment.content).toEqual([{ type: "paragraph" }]);
    expect(comment.owner!.id).toBe("u1");
  });

  it("rehydrates a plain-text note", () => {
    const comment = new TaskComment().rehydrate({
      jsonApi: { type: "taskcomments", id: "k1", attributes: { content: "123" }, relationships: {} },
      included: [],
    } as any);
    expect(comment.content).toEqual([{ type: "paragraph", content: [{ type: "text", text: "123", styles: {} }] }]);
  });

  it("a comment without author has owner undefined", () => {
    const comment = new TaskComment().rehydrate({
      jsonApi: { type: "taskcomments", id: "k1", attributes: { content: "[]" }, relationships: {} },
      included: [],
    } as any);
    expect(comment.owner).toBeUndefined();
  });

  it("createJsonApi for a new comment links its task", () => {
    const json = new TaskComment().createJsonApi({ id: "k1", content: [{ type: "paragraph" }], taskId: "t1" });
    expect(json.data.type).toBe("taskcomments");
    expect(json.data.attributes.content).toBe(JSON.stringify([{ type: "paragraph" }]));
    expect(json.data.relationships.task).toEqual({ data: { type: "tasks", id: "t1" } });
  });

  it("createJsonApi for an edit sends only the content", () => {
    const json = new TaskComment().createJsonApi({ id: "k1", content: [] });
    expect(json.data.attributes).toEqual({ content: "[]" });
    expect(json.data.relationships).toEqual({});
  });
});
