import { configureTodos } from "@carlonicora/nja-todos/web/core";
import { Modules } from "@carlonicora/nextjs-jsonapi/core";

configureTodos({
  relationships: [{ key: "project", module: () => Modules.Project, cardinality: "one", project: true }],
  taskPath: (task) => `/tasks?task=${task.id}`,
  pageUrl: "/tasks",
  timeline: true,
});
