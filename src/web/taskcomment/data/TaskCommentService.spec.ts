import { HttpMethod } from "@carlonicora/nextjs-jsonapi/core";
import { readFileSync } from "fs";
import path from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TaskCommentService } from "./TaskCommentService";

vi.mock("@carlonicora/nextjs-jsonapi/core", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@carlonicora/nextjs-jsonapi/core")>();
  return {
    ...actual,
    Modules: { Task: { name: "tasks" }, TaskComment: { name: "taskcomments" }, User: { name: "users" } },
  };
});

const type = { name: "taskcomments" };

describe("TaskCommentService", () => {
  let callApi: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    callApi = vi
      .spyOn(TaskCommentService as unknown as { callApi: (p: unknown) => Promise<unknown> }, "callApi")
      .mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const expectCall = (expected: Record<string, unknown>) =>
    expect(callApi).toHaveBeenCalledWith(expect.objectContaining({ type, suppressGlobalError: true, ...expected }));

  it("findMany reads the comments of a task", async () => {
    await TaskCommentService.findMany({ taskId: "t1", fetchAll: true });
    expectCall({ method: HttpMethod.GET, endpoint: "tasks/t1/taskcomments?fetchAll=true" });
  });

  it("findMany passes the next and previous page refs to callApi", async () => {
    const next = {} as any;
    const prev = {} as any;
    await TaskCommentService.findMany({ taskId: "t1", next, prev });
    expectCall({ next, previous: prev });
  });

  it("create posts the comment", async () => {
    const input = { id: "k1", content: [], taskId: "t1" };
    await TaskCommentService.create(input);
    expectCall({ method: HttpMethod.POST, endpoint: "taskcomments", input });
  });

  it("update puts the comment", async () => {
    const input = { id: "k1", content: [] };
    await TaskCommentService.update(input);
    expectCall({ method: HttpMethod.PUT, endpoint: "taskcomments/k1", input });
  });

  it("delete deletes the comment", async () => {
    await TaskCommentService.delete({ id: "k1" });
    expectCall({ method: HttpMethod.DELETE, endpoint: "taskcomments/k1" });
  });

  it("the source never sets overridesJsonApiCreation", () => {
    expect(readFileSync(path.join(__dirname, "TaskCommentService.ts"), "utf8")).not.toContain(
      "overridesJsonApiCreation",
    );
  });
});
