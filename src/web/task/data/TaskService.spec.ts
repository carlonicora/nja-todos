import { HttpMethod } from "@carlonicora/nextjs-jsonapi/core";
import { readFileSync } from "fs";
import path from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { configureTodos } from "../../config/todos.config";
import { TaskService } from "./TaskService";

vi.mock("@carlonicora/nextjs-jsonapi/core", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@carlonicora/nextjs-jsonapi/core")>();
  return {
    ...actual,
    Modules: { Task: { name: "tasks" }, TaskComment: { name: "taskcomments" }, User: { name: "users" } },
  };
});

const type = { name: "tasks" };

describe("TaskService", () => {
  let callApi: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.stubGlobal(Symbol.for("nja-todos.config") as unknown as string, undefined);
    configureTodos({
      relationships: [{ key: "campaign", module: () => ({ name: "campaigns" }) as any, cardinality: "one" }],
    });
    callApi = vi
      .spyOn(TaskService as unknown as { callApi: (p: unknown) => Promise<unknown> }, "callApi")
      .mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const expectCall = (expected: Record<string, unknown>) =>
    expect(callApi).toHaveBeenCalledWith(expect.objectContaining({ type, suppressGlobalError: true, ...expected }));

  it("findOne reads one task", async () => {
    await TaskService.findOne({ id: "t1" });
    expectCall({ method: HttpMethod.GET, endpoint: "tasks/t1" });
  });

  it("findMany adds the list parameters in the fixed order", async () => {
    await TaskService.findMany({
      filterPriority: "high,low",
      completedFilter: "completed",
      search: "x",
      fetchAll: true,
      pageSize: 5,
      sort: "-name",
    });
    expectCall({
      method: HttpMethod.GET,
      endpoint:
        "tasks?filterPriority=high,low&completedFilter=completed&search=x&fetchAll=true&page[size]=5&sort=-name",
    });
  });

  it("findMany without parameters reads tasks", async () => {
    await TaskService.findMany({});
    expectCall({ method: HttpMethod.GET, endpoint: "tasks" });
  });

  it("findManyByRelated reads the tasks of a linked record", async () => {
    await TaskService.findManyByRelated({ key: "campaign", id: "c1" });
    expectCall({ method: HttpMethod.GET, endpoint: "campaigns/c1/tasks" });
  });

  it("every list read passes the next and previous page refs to callApi", async () => {
    const next = {} as any;
    const prev = {} as any;
    await TaskService.findMany({ next, prev });
    expectCall({ next, previous: prev });
    await TaskService.findManyByRelated({ key: "campaign", id: "c1", next, prev });
    expectCall({ next, previous: prev });
    await TaskService.findManyByUser({ userId: "u1", next, prev });
    expectCall({ next, previous: prev });
  });

  it("passes the total ref of a list read to callApi", async () => {
    const total = {};
    await TaskService.findMany({ total });
    await TaskService.findManyByRelated({ key: "campaign", id: "c1", total });
    await TaskService.findManyByUser({ userId: "u1", total });
    expect(callApi.mock.calls).toHaveLength(3);
    for (const call of callApi.mock.calls) expect((call[0] as { total?: unknown }).total).toBe(total);

    callApi.mockClear();
    await TaskService.findMany({});
    await TaskService.findManyByRelated({ key: "campaign", id: "c1" });
    await TaskService.findManyByUser({ userId: "u1" });
    expect(callApi.mock.calls).toHaveLength(3);
    for (const call of callApi.mock.calls) expect((call[0] as { total?: unknown }).total).toBeUndefined();
  });

  it("findManyByRelated rejects a key that is not configured", async () => {
    await expect(TaskService.findManyByRelated({ key: "nope", id: "c1" })).rejects.toThrow(
      'nja-todos: no relationship "nope" is configured',
    );
  });

  it("findManyByUser reads the tasks of a user", async () => {
    await TaskService.findManyByUser({ userId: "u1", creator: true });
    expectCall({ method: HttpMethod.GET, endpoint: "users/u1/tasks?creator=true" });
    await TaskService.findManyByUser({ userId: "u1" });
    expectCall({ method: HttpMethod.GET, endpoint: "users/u1/tasks" });
  });

  it("every list read sends the window as local calendar dates", async () => {
    const window = { windowFrom: new Date(2026, 11, 4), windowTo: new Date(2027, 0, 14) };
    const query = "windowFrom=2026-12-04&windowTo=2027-01-14";
    await TaskService.findMany(window);
    expectCall({ endpoint: `tasks?${query}` });
    await TaskService.findManyByUser({ userId: "u1", ...window });
    expectCall({ endpoint: `users/u1/tasks?${query}` });
    await TaskService.findManyByRelated({ key: "campaign", id: "c1", ...window });
    expectCall({ endpoint: `campaigns/c1/tasks?${query}` });
  });

  it("no list read sends a window it was not given", async () => {
    await TaskService.findMany({ search: "x" });
    await TaskService.findManyByUser({ userId: "u1", search: "x" });
    await TaskService.findManyByRelated({ key: "campaign", id: "c1", search: "x" });
    expect(callApi.mock.calls).toHaveLength(3);
    for (const call of callApi.mock.calls) {
      const { endpoint } = call[0] as { endpoint: string };
      expect(endpoint).not.toContain("windowFrom");
      expect(endpoint).not.toContain("windowTo");
    }
  });

  it("create posts the input", async () => {
    const input = { id: "t1", name: "Call" };
    await TaskService.create(input);
    expectCall({ method: HttpMethod.POST, endpoint: "tasks", input });
  });

  it("update puts the input", async () => {
    const input = { id: "t1", name: "Call" };
    await TaskService.update(input);
    expectCall({ method: HttpMethod.PUT, endpoint: "tasks/t1", input });
  });

  it("patch patches the input", async () => {
    await TaskService.patch({ id: "t1", dueDate: null });
    expectCall({ method: HttpMethod.PATCH, endpoint: "tasks/t1", input: { id: "t1", dueDate: null } });
  });

  it("patchRelationships patches the links", async () => {
    await TaskService.patchRelationships({ id: "t1", related: { campaign: "c1" } });
    expectCall({
      method: HttpMethod.PATCH,
      endpoint: "tasks/t1/relationships",
      input: { id: "t1", related: { campaign: "c1" } },
    });
  });

  it("toggleComplete patches the completed flag", async () => {
    await TaskService.toggleComplete({ taskId: "t1", completed: true });
    expectCall({
      method: HttpMethod.PATCH,
      endpoint: "tasks/t1/toggle-complete",
      input: { id: "t1", completed: true },
    });
  });

  it("changeAssignee patches the assignee with no body", async () => {
    await TaskService.changeAssignee({ taskId: "t1", assigneeId: "u2" });
    expectCall({ method: HttpMethod.PATCH, endpoint: "tasks/t1/assignee/u2" });
    expect(callApi.mock.calls[0][0]).not.toHaveProperty("input");
  });

  it("clearAssignee deletes the assignee", async () => {
    await TaskService.clearAssignee({ taskId: "t1" });
    expectCall({ method: HttpMethod.DELETE, endpoint: "tasks/t1/assignee" });
  });

  it("delete deletes the task", async () => {
    await TaskService.delete({ id: "t1" });
    expectCall({ method: HttpMethod.DELETE, endpoint: "tasks/t1" });
  });

  it("no call sets overridesJsonApiCreation", async () => {
    await TaskService.findOne({ id: "t1" });
    await TaskService.findMany({});
    await TaskService.findManyByRelated({ key: "campaign", id: "c1" });
    await TaskService.findManyByUser({ userId: "u1" });
    await TaskService.create({ id: "t1" });
    await TaskService.update({ id: "t1" });
    await TaskService.patch({ id: "t1" });
    await TaskService.patchRelationships({ id: "t1", related: {} });
    await TaskService.toggleComplete({ taskId: "t1", completed: false });
    await TaskService.changeAssignee({ taskId: "t1", assigneeId: "u2" });
    await TaskService.clearAssignee({ taskId: "t1" });
    await TaskService.delete({ id: "t1" });
    expect(callApi.mock.calls).toHaveLength(12);
    for (const call of callApi.mock.calls) expect(call[0]).not.toHaveProperty("overridesJsonApiCreation");
    expect(readFileSync(path.join(__dirname, "TaskService.ts"), "utf8")).not.toContain("overridesJsonApiCreation");
  });
});
