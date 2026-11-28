import type { TodosRelationshipConfig } from "@carlonicora/nja-todos/api";
import { documentMeta } from "src/features/document/entities/document.meta";
import { personMeta } from "src/features/person/entities/person.meta";
import { projectMeta } from "src/features/project/entities/project.meta";

export const todosRelationships: TodosRelationshipConfig[] = [
  {
    key: "project",
    model: projectMeta,
    relationship: "PART_OF",
    direction: "out",
    cardinality: "one",
    required: true,
    immutable: true,
    description: "The project this task belongs to.",
    reverse: { name: "tasks", description: "The tasks of this project.", cardinality: "many" },
  },
  {
    key: "people",
    model: personMeta,
    relationship: "CONCERNS",
    direction: "out",
    cardinality: "many",
    dtoKey: "persons",
  },
  {
    key: "sourceDocument",
    model: documentMeta,
    relationship: "EXTRACTED_FROM",
    direction: "out",
    cardinality: "one",
    readOnly: true,
  },
];
