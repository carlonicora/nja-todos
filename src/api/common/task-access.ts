import type { SecurityService } from "@carlonicora/nestjs-neo4jsonapi";
import type { TodosModuleConfig, TodosRelationshipConfig } from "../config/todos.config";

/** The edge of a configured relationship, seen from the task: `-[:X]->` or `<-[:X]-`. */
export const relationshipHop = (entry: Pick<TodosRelationshipConfig, "direction" | "relationship">): string =>
  entry.direction === "out" ? `-[:${entry.relationship}]->` : `<-[:${entry.relationship}]-`;

/**
 * The read rule as a boolean Cypher expression: true when the user bound to `userAlias` created the
 * task, is its assignee, or is admitted by a relationship whose `access` admits them (`grantOnly`
 * ones included). An OR chain without outer parentheses: wrap it before combining it with AND.
 *
 * `userAlias` must be bound: an unbound alias inside EXISTS would match any user.
 * The edge types, labels and the access function's text are code from the app's configuration,
 * never request data; the linked alias is built from the entry's index, never from its key.
 */
export function buildTaskAccessPredicate(params: {
  config: TodosModuleConfig;
  taskAlias: string;
  userAlias: string;
  ownerEdge: string;
  assigneeEdge: string;
  securityService: SecurityService;
}): string {
  const { taskAlias, userAlias } = params;

  const alternatives = [
    `EXISTS { MATCH (${taskAlias})-[:${params.ownerEdge}]->(${userAlias}) }`,
    `EXISTS { MATCH (${taskAlias})-[:${params.assigneeEdge}]->(${userAlias}) }`,
  ];

  params.config.relationships.forEach((entry, index) => {
    if (!entry.access) return;
    const label = entry.model.labelName;
    const hop = relationshipHop(entry);

    if (entry.access === "company") {
      alternatives.push(`EXISTS { MATCH (${taskAlias})${hop}(:${label}) }`);
      return;
    }

    const linked = `${taskAlias}_access_${index}`;
    let condition: string;
    if (entry.access === "record") {
      // The linked label is not the route's own, hence `related`: a role without Read on it is refused.
      condition = `WHERE ${params.securityService.recordAccess({ label, alias: linked, action: "read", related: true })}`;
    } else {
      condition = entry.access({ linked, currentUser: userAlias });
      if (!/^\s*WHERE\s/i.test(condition))
        throw new Error(`nja-todos: access of "${entry.key}" must return a WHERE clause`);
    }
    alternatives.push(`EXISTS { MATCH (${taskAlias})${hop}(${linked}:${label}) ${condition} }`);
  });

  return alternatives.join("\n      OR ");
}
