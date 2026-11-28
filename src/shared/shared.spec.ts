import { describe, expect, it } from "vitest";
import {
  TASK_ASSIGNEE_PATH,
  TASK_COMMENT_ENDPOINT,
  TASK_ENDPOINT,
  TASK_RELATIONSHIPS_PATH,
  TASK_TOGGLE_COMPLETE_PATH,
  TaskPriority,
  TODOS_MODULE_IDS,
  TodosEvent,
  TodosNotificationType,
  type TaskCompletedFilter,
} from "./index";

describe("shared constants", () => {
  it("keeps a360ai's two module ids", () => {
    expect(TODOS_MODULE_IDS).toEqual({
      Task: "d9f53925-ad69-4abb-abd0-ef39a836593f",
      TaskComment: "aca5c9c5-7ccd-424a-a8a5-88bb013bd1e0",
    });
  });

  it("names the endpoints", () => {
    expect(TASK_ENDPOINT).toBe("tasks");
    expect(TASK_COMMENT_ENDPOINT).toBe("taskcomments");
  });

  it("names the task sub-paths the API routes and the web service share", () => {
    expect(TASK_RELATIONSHIPS_PATH).toBe("relationships");
    expect(TASK_TOGGLE_COMPLETE_PATH).toBe("toggle-complete");
    expect(TASK_ASSIGNEE_PATH).toBe("assignee");
  });

  it("has exactly three priorities", () => {
    expect(Object.values(TaskPriority)).toEqual(["high", "medium", "low"]);
  });

  it("names the notification types", () => {
    expect(TodosNotificationType).toEqual({
      TaskAssigned: "task_assigned",
      TaskCompleted: "task_completed",
      TaskCommentedOn: "task_commented_on",
    });
  });

  it("names every event", () => {
    expect(TodosEvent).toEqual({
      TaskCreated: "todos.task.created",
      TaskUpdated: "todos.task.updated",
      TaskCompleted: "todos.task.completed",
      TaskReopened: "todos.task.reopened",
      TaskAssigneeChanged: "todos.task.assignee_changed",
      TaskLinksChanged: "todos.task.links_changed",
      TaskDeleted: "todos.task.deleted",
      CommentCreated: "todos.comment.created",
      CommentUpdated: "todos.comment.updated",
      CommentDeleted: "todos.comment.deleted",
    });
  });

  it("accepts the three completed-filter values", () => {
    const values: TaskCompletedFilter[] = ["completed", "overdue", "all"];
    expect(values).toHaveLength(3);
  });
});
