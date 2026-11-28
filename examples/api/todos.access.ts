import type { TodosRelationshipConfig } from "@carlonicora/nja-todos/api";
import { projectMeta } from "src/features/project/entities/project.meta";

// Every user of the company sees a task linked to a project.
export const projectSeenByCompany: TodosRelationshipConfig = {
  key: "project",
  model: projectMeta,
  relationship: "PART_OF",
  direction: "out",
  cardinality: "one",
  access: "company",
};

// Only the members of the project see a task linked to it.
export const projectSeenByMembers: TodosRelationshipConfig = {
  ...projectSeenByCompany,
  access: ({ linked, currentUser }) => `WHERE (${currentUser})-[:MEMBER_OF]->(${linked})`,
};
