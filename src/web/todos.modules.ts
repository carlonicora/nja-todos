import { Modules, type ModuleWithPermissions } from "@carlonicora/nextjs-jsonapi/core";

/**
 * The registry entries `Task` and `TaskComment`, typed without the app's `AppModuleDefinitions`
 * augmentation. It is the same Proxy object as `Modules`.
 */
export const TodosModules = Modules as unknown as {
  readonly Task: ModuleWithPermissions;
  readonly TaskComment: ModuleWithPermissions;
};
