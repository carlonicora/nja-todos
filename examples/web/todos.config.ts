import { configureTodos } from "@carlonicora/nja-todos/web/core";
import { Modules } from "@carlonicora/nextjs-jsonapi/core";

configureTodos({
  relationships: [
    {
      key: "project",
      module: () => Modules.Project,
      cardinality: "one",
      required: true,
      immutable: true,
      project: true,
    },
    { key: "people", module: () => Modules.Person, cardinality: "many", dtoKey: "persons" },
    { key: "sourceDocument", module: () => Modules.Document, cardinality: "one", readOnly: true },
  ],
  taskPath: (task) => `/projects/${task.related("project")?.id}/tasks?task=${task.id}`,
  pageUrl: "/tasks",
  timeline: true,
});
