import { Entity } from "@carlonicora/nestjs-neo4jsonapi";

export type Project = Entity & { name: string };
