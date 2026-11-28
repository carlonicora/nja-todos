/**
 * Helpers that apply decorators in code, for the controller classes `TodosModule.forRoot` builds
 * (Decisions on record → "Dynamic classes").
 */

/** Any class constructor: a controller class or a DTO class built at runtime. */
type AnyClass = abstract new (...args: any[]) => unknown;

/**
 * Applies method decorators to `target.prototype[key]` one at a time, in the given order, so a
 * wrapper decorator (`@CacheInvalidate`, `@Audit`, …) sees the metadata written before it and
 * copies it onto its wrapper.
 */
export function decorateMethod(target: AnyClass, key: string, decorators: MethodDecorator[]): void {
  for (const decorator of decorators) {
    const descriptor = Object.getOwnPropertyDescriptor(target.prototype, key)!;
    const result = decorator(target.prototype, key, descriptor);
    if (result) Object.defineProperty(target.prototype, key, result);
  }
}

/** Applies class decorators in the given order; a decorator that returns a class replaces the target. */
export function decorateClass<T extends AnyClass>(target: T, decorators: ClassDecorator[]): T {
  let current = target;
  for (const decorator of decorators) current = (decorator(current) as unknown as T | undefined) ?? current;
  return current;
}

/**
 * Sets the declared type of one handler parameter, so the global `ValidationPipe`
 * (`whitelist: true, transform: true`) validates the body against a class built at runtime.
 */
export function setParamType(target: AnyClass, key: string, index: number, type: AnyClass): void {
  const types = [...(Reflect.getMetadata("design:paramtypes", target.prototype, key) ?? [])];
  types[index] = type;
  Reflect.defineMetadata("design:paramtypes", types, target.prototype, key);
}
