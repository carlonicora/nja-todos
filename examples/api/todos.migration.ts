import type { MigrationInterface } from "@carlonicora/nestjs-neo4jsonapi";
import { todosModuleSeedQueries } from "@carlonicora/nja-todos/seed";
import { CORE_FEATURE_ID } from "src/config/feature.ids";

export const migration: MigrationInterface[] = todosModuleSeedQueries({ featureId: CORE_FEATURE_ID });
