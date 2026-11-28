export const TodosEvent = {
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
} as const;
