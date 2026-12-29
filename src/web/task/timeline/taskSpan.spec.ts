import { afterEach, describe, expect, it, vi } from "vitest";
import { taskSpan } from "./taskSpan";

describe("taskSpan", () => {
  // Spec files share a worker: the next file must not load in a stubbed zone.
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("covers every local day of the slot", () => {
    expect(
      taskSpan({ startsAt: new Date(2026, 11, 7, 9), endsAt: new Date(2026, 11, 9, 17), dueDate: undefined }),
    ).toEqual({ kind: "slot", startDay: new Date(2026, 11, 7), endDay: new Date(2026, 11, 9) });
  });

  it("does not paint the day a slot ends on at exactly 00:00", () => {
    const span = taskSpan({
      startsAt: new Date(2026, 11, 8, 9),
      endsAt: new Date(2026, 11, 9, 0, 0),
      dueDate: undefined,
    });
    expect(span?.endDay).toEqual(new Date(2026, 11, 8));
  });

  it("puts a due date on its own calendar day", () => {
    expect(taskSpan({ startsAt: undefined, endsAt: undefined, dueDate: new Date("2026-12-11") })).toEqual({
      kind: "due",
      startDay: new Date(2026, 11, 11),
      endDay: new Date(2026, 11, 11),
    });
  });

  it("puts a due date on its own calendar day west of UTC", () => {
    vi.stubEnv("TZ", "America/Los_Angeles");
    expect(new Date(2026, 11, 11).getTimezoneOffset()).toBe(480);

    const span = taskSpan({ startsAt: undefined, endsAt: undefined, dueDate: new Date("2026-12-11") });
    expect(span).toEqual({ kind: "due", startDay: new Date(2026, 11, 11), endDay: new Date(2026, 11, 11) });
  });

  it("prefers the slot over the due date", () => {
    const span = taskSpan({
      startsAt: new Date(2026, 11, 7, 9),
      endsAt: new Date(2026, 11, 7, 10),
      dueDate: new Date("2026-12-11"),
    });
    expect(span).toEqual({ kind: "slot", startDay: new Date(2026, 11, 7), endDay: new Date(2026, 11, 7) });
  });

  it("has no span without dates, or with half a slot", () => {
    expect(taskSpan({ startsAt: undefined, endsAt: undefined, dueDate: undefined })).toBeUndefined();
    expect(taskSpan({ startsAt: new Date(2026, 11, 7, 9), endsAt: undefined, dueDate: undefined })).toBeUndefined();
  });
});
