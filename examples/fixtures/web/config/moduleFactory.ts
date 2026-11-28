import type { ModuleFactory } from "@carlonicora/nextjs-jsonapi/core";

export const moduleFactory: ModuleFactory = (params) => ({
  pageUrl: params.pageUrl,
  name: params.name,
  model: params.model,
  feature: params.feature,
  moduleId: params.moduleId,
  cache: params.cache,
  icon: params.icon,
  inclusions: params.inclusions ?? {},
});
