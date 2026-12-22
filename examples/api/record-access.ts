import type { TodosRelationshipConfig } from "@carlonicora/nja-todos/api";
import { documentMeta } from "src/features/document/entities/document.meta";
import { personMeta } from "src/features/person/entities/person.meta";

export const recordAccessRelationships: TodosRelationshipConfig[] = [
  // Whoever may read one of the linked people sees the task. The others do not get that link.
  {
    key: "people",
    model: personMeta,
    relationship: "CONCERNS",
    direction: "out",
    cardinality: "many",
    access: "record",
  },
  // Whoever may read a document that mentions the task sees the task. The task never lists the document.
  {
    key: "mentioningDocument",
    model: documentMeta,
    relationship: "MENTIONS",
    direction: "in",
    cardinality: "many",
    access: "record",
    grantOnly: true,
  },
];
