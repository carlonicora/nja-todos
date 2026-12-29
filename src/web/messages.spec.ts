import { readFileSync } from "fs";
import path from "path";
import { describe, expect, it } from "vitest";

const load = (locale: string) =>
  JSON.parse(readFileSync(path.resolve(__dirname, `../../messages/${locale}.json`), "utf8")) as Record<string, unknown>;

const leaves = (value: unknown, prefix = ""): Array<[string, unknown]> => {
  if (value !== null && typeof value === "object" && !Array.isArray(value))
    return Object.entries(value as Record<string, unknown>).flatMap(([key, child]) =>
      leaves(child, prefix ? `${prefix}.${key}` : key),
    );
  return [[prefix, value]];
};

const resolve = (messages: Record<string, unknown>, key: string): unknown =>
  key.split(".").reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], messages);

const REQUIRED_KEYS = [
  "task.my_tasks",
  "task.my_created_tasks",
  "task.priorities",
  "task.actions.copy_link",
  "task.messages.saved_title",
  "task.messages.saved_description",
  "task.edit",
  "task.create",
  "task.read_only",
  "task.views.list",
  "task.views.matrix",
  "task.filter.completed",
  "task.filter.overdue",
  "task.filter.priority",
  "task.filter.clear",
  "task.fields.name.error",
  "task.fields.name.label",
  "task.fields.name.placeholder",
  "task.fields.owner.label",
  "task.fields.priority.label",
  "task.fields.priority.placeholder",
  "task.fields.priority.none",
  "task.fields.assignee.label",
  "task.fields.assignee.placeholder",
  "task.fields.assignee.clear",
  "task.fields.due_date.label",
  "task.fields.due_date.placeholder",
  "task.fields.description.label",
  "task.fields.relationships.label",
  "task.fields.related.required",
  "task.fields.related.hidden",
  "task.fields.created_at.label",
  "task.fields.updated_at.label",
  "task.buttons.mark_complete",
  "task.buttons.completed",
  "task.eisenhower.do",
  "task.eisenhower.defer",
  "task.eisenhower.delegate",
  "task.eisenhower.delete",
  "task.eisenhower_matrix",
  "task.tabs.comments",
  "task.delete.title",
  "task.delete.subtitle",
  "task.delete.description",
  "task.messages.not_found",
  "task.messages.not_found_description",
  "task.errors.load",
  "task.errors.save",
  "task.errors.copy_link",
  "task.views.timeline",
  "task.fields.starts_at.label",
  "task.fields.starts_at.placeholder",
  "task.fields.ends_at.label",
  "task.fields.ends_at.placeholder",
  "task.fields.ends_at.error",
  "task.timeline.project",
  "task.timeline.no_project",
  "task.timeline.open",
  "task.timeline.today",
  "task.timeline.previous",
  "task.timeline.next",
  "task.timeline.zoom.day",
  "task.timeline.zoom.week",
  "task.timeline.zoom.month",
  "task.timeline.hide_done",
  "task.timeline.collapse",
  "task.timeline.expand",
  "task.timeline.empty",
  "task.timeline.load_error",
  "taskcomment.buttons.comment",
  "taskcomment.buttons.edit",
  "taskcomment.buttons.save",
  "taskcomment.buttons.cancel",
  "taskcomment.placeholder",
  "taskcomment.delete.title",
  "taskcomment.delete.subtitle",
  "taskcomment.delete.description",
  "taskcomment.errors.save",
  "notification.task_assigned.title",
  "notification.task_assigned.description",
  "notification.task_assigned.buttons.action",
  "notification.task_completed.title",
  "notification.task_completed.description",
  "notification.task_completed.buttons.action",
  "notification.task_commented_on.title",
  "notification.task_commented_on.description",
  "notification.task_commented_on.buttons.action",
];

describe("package messages", () => {
  const en = load("en");
  const it_ = load("it");

  it("en and it have the same keys", () => {
    const keys = (messages: Record<string, unknown>) =>
      leaves(messages)
        .map(([key]) => key)
        .sort();
    expect(keys(it_)).toEqual(keys(en));
  });

  it("every key the components use exists", () => {
    for (const messages of [en, it_])
      for (const key of REQUIRED_KEYS) {
        const value = resolve(messages, key);
        expect(typeof value, key).toBe("string");
        expect((value as string).length, key).toBeGreaterThan(0);
      }
  });

  it("no value is empty", () => {
    for (const messages of [en, it_])
      for (const [key, value] of leaves(messages)) {
        expect(typeof value, key).toBe("string");
        expect((value as string).trim().length, key).toBeGreaterThan(0);
      }
  });
});
