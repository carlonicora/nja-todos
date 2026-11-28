import { TODOS_MODULE_IDS } from "../shared/todos.module.ids";

/** One seed query; structurally a library `MigrationInterface`, so an app spreads it into its `migration` array. */
export type TodosSeedQuery = { query: string; queryParams: Record<string, unknown> };

/** The app's module seed query (`moduleQuery` of Wyrdli's migration queries), copied verbatim. */
export const TODOS_MODULE_SEED_QUERY = `
    MERGE (module:Module {id: $moduleId})
    ON CREATE SET
        module.name=$moduleName,
        module.permissions = $permissions,
        module.isCore = $isCore,
        module.createdAt = datetime(),
        module.updatedAt = datetime()
    ON MATCH SET
        module.name = $moduleName,
        module.isCore = $isCore,
        module.updatedAt = CASE WHEN module.permissions <> $permissions THEN datetime() ELSE module.updatedAt END,
        module.permissions = CASE WHEN module.permissions <> $permissions THEN $permissions ELSE module.permissions END
    WITH module

    MATCH (feature:Feature) WHERE $featureId IS NOT NULL AND feature.id = $featureId
    WITH module, feature
    WHERE feature IS NOT NULL
    MERGE (module)-[:IN_FEATURE]->(feature)
`;

/** Read-only starting permissions (the literal value of the library's `Action.Read`); the app's permission file sets the grants. */
const READ_ONLY = JSON.stringify([{ type: "read", value: true }]);

/** The Task and Task Comment module nodes, both in the given feature. */
export function todosModuleSeedQueries(params: { featureId: string }): TodosSeedQuery[] {
  return [
    {
      query: TODOS_MODULE_SEED_QUERY,
      queryParams: {
        moduleId: TODOS_MODULE_IDS.Task,
        moduleName: "Task",
        featureId: params.featureId,
        isCore: true,
        permissions: READ_ONLY,
      },
    },
    {
      query: TODOS_MODULE_SEED_QUERY,
      queryParams: {
        moduleId: TODOS_MODULE_IDS.TaskComment,
        moduleName: "TaskComment",
        featureId: params.featureId,
        isCore: true,
        permissions: READ_ONLY,
      },
    },
  ];
}
