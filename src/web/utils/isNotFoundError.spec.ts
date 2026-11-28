import { describe, expect, it } from "vitest";
import { isNotFoundError, isTaskGoneError } from "./isNotFoundError";

describe("isNotFoundError (opening a task)", () => {
  it.each([400, 403, 404])("status %i means not found (gone, or in another campaign or company)", (status) => {
    expect(isNotFoundError({ status })).toBe(true);
  });

  it.each([401, 409, 500])("status %i is another error", (status) => {
    expect(isNotFoundError({ status })).toBe(false);
  });

  it("an error without a status is not a not-found", () => {
    expect(isNotFoundError(new Error("network"))).toBe(false);
    expect(isNotFoundError(undefined)).toBe(false);
    expect(isNotFoundError(null)).toBe(false);
  });
});

describe("isTaskGoneError (a save)", () => {
  it("404 means the task is gone", () => {
    expect(isTaskGoneError({ status: 404 })).toBe(true);
  });

  it.each([400, 403, 401, 409, 500])("status %i is an ordinary save error", (status) => {
    expect(isTaskGoneError({ status })).toBe(false);
  });

  it("an error without a status is an ordinary save error", () => {
    expect(isTaskGoneError(new Error("network"))).toBe(false);
    expect(isTaskGoneError(undefined)).toBe(false);
    expect(isTaskGoneError(null)).toBe(false);
  });
});
