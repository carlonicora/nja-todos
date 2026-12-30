import { describe, expect, it } from "vitest";
import * as core from "../../core";
import { dueDateDay } from "./dueDate";
import { isTaskOverdue } from "./isTaskOverdue";

// Same rule as the API's `overdue` filter (task.repository.ts TASK_OVERDUE_RULE):
// not completed, a due date, and that date strictly before today, compared as dates.
// Due dates are built the way the model builds them, `new Date("YYYY-MM-DD")` (UTC midnight), and
// "now" is a local time. Run under the default zone and under TZ=America/New_York.
describe("isTaskOverdue", () => {
  const now = new Date(2026, 10, 27, 15, 30); // 27 Nov 2026, mid-afternoon, local time

  it("a task due today is not overdue, at any time of the local day", () => {
    expect(isTaskOverdue({ dueDate: new Date("2026-11-27"), completed: false }, now)).toBe(false);
    expect(isTaskOverdue({ dueDate: new Date("2026-11-27"), completed: false }, new Date(2026, 10, 27, 0, 1))).toBe(
      false,
    );
    expect(isTaskOverdue({ dueDate: new Date("2026-11-27"), completed: false }, new Date(2026, 10, 27, 23, 59))).toBe(
      false,
    );
  });

  it("a task due yesterday is overdue", () => {
    expect(isTaskOverdue({ dueDate: new Date("2026-11-26"), completed: false }, now)).toBe(true);
    expect(isTaskOverdue({ dueDate: new Date("2026-11-26"), completed: false }, new Date(2026, 10, 27, 0, 1))).toBe(
      true,
    );
  });

  it("a task due tomorrow is not overdue", () => {
    expect(isTaskOverdue({ dueDate: new Date("2026-11-28"), completed: false }, now)).toBe(false);
  });

  it("a completed task is never overdue", () => {
    expect(isTaskOverdue({ dueDate: new Date("2026-11-20"), completed: true }, now)).toBe(false);
  });

  it("no due date, or no clock yet (server render), is not overdue", () => {
    expect(isTaskOverdue({ dueDate: undefined, completed: false }, now)).toBe(false);
    expect(isTaskOverdue({ dueDate: new Date("2026-11-20"), completed: false }, undefined)).toBe(false);
  });

  it("is exported from web/core with dueDateDay", () => {
    expect(core.isTaskOverdue).toBe(isTaskOverdue);
    expect(core.dueDateDay).toBe(dueDateDay);
  });
});
