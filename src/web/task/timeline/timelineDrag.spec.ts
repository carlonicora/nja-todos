import { formatLocalDate } from "@carlonicora/nextjs-jsonapi/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { taskSpan } from "./taskSpan";
import { clampDragDays, DragMode, dragResult } from "./timelineDrag";
import { addDays, TimelineWindow } from "./timelineWindow";

const WINDOW: TimelineWindow = { start: new Date(2026, 11, 4), days: 42 };

const slot = (startsAt: Date, endsAt: Date) => ({ startsAt, endsAt, dueDate: undefined });
/** A 09:00–17:00 slot over the window's days `first`..`last`. */
const daysSlot = (first: number, last: number) =>
  slot(addDays(new Date(2026, 11, 4, 9), first), addDays(new Date(2026, 11, 4, 17), last));
const due = { startsAt: undefined, endsAt: undefined, dueDate: new Date("2026-12-11") };

const clamp = (task: ReturnType<typeof slot> | typeof due, mode: DragMode, days: number) =>
  clampDragDays({ task, span: taskSpan(task)!, mode, days, window: WINDOW });

describe("dragResult", () => {
  const threeDays = slot(new Date(2026, 11, 7, 9), new Date(2026, 11, 9, 17));

  it("moves both ends of a slot and keeps their times", () => {
    expect(
      dragResult({ task: slot(new Date(2026, 11, 7, 9), new Date(2026, 11, 8, 17)), mode: "move", days: 2 }),
    ).toStrictEqual({ startsAt: new Date(2026, 11, 9, 9), endsAt: new Date(2026, 11, 10, 17) });
  });

  it("leaves the due date of a slot task alone", () => {
    const change = dragResult({ task: { ...threeDays, dueDate: new Date("2026-12-11") }, mode: "move", days: 1 });
    expect(change).not.toHaveProperty("dueDate");
  });

  it("moves the due date of a task without a slot", () => {
    const change = dragResult({ task: due, mode: "move", days: 1 });
    expect(Object.keys(change!)).toEqual(["dueDate"]);
    expect(formatLocalDate(change!.dueDate!)).toBe("2026-12-12");
  });

  it("does not stretch a due date", () => {
    expect(dragResult({ task: due, mode: "start", days: -1 })).toBeUndefined();
    expect(dragResult({ task: due, mode: "end", days: 1 })).toBeUndefined();
  });

  it("moves one end and returns both", () => {
    expect(dragResult({ task: threeDays, mode: "end", days: -1 })).toStrictEqual({
      startsAt: new Date(2026, 11, 7, 9),
      endsAt: new Date(2026, 11, 8, 17),
    });
    expect(dragResult({ task: threeDays, mode: "start", days: 1 })).toStrictEqual({
      startsAt: new Date(2026, 11, 8, 9),
      endsAt: new Date(2026, 11, 9, 17),
    });
  });

  it("refuses an end that is not after the start", () => {
    expect(dragResult({ task: threeDays, mode: "start", days: 5 })).toBeUndefined();
  });

  it("changes nothing for zero days", () => {
    expect(dragResult({ task: threeDays, mode: "move", days: 0 })).toBeUndefined();
    expect(dragResult({ task: due, mode: "move", days: 0 })).toBeUndefined();
  });

  describe("on a clock-change day (Europe/Rome)", () => {
    beforeEach(() => {
      vi.stubEnv("TZ", "Europe/Rome");
    });

    // Spec files share a worker: the next file must not load in this zone.
    afterEach(() => {
      vi.unstubAllEnvs();
    });

    it("runs in the stubbed zone", () => {
      expect(new Date(2027, 2, 29).getTimezoneOffset()).toBe(-120);
    });

    it("keeps the times of day", () => {
      const change = dragResult({
        task: slot(new Date(2027, 2, 27, 9), new Date(2027, 2, 27, 10)),
        mode: "move",
        days: 1,
      });
      expect(change).toStrictEqual({ startsAt: new Date(2027, 2, 28, 9), endsAt: new Date(2027, 2, 28, 10) });
      expect([change!.startsAt!.getHours(), change!.endsAt!.getHours()]).toEqual([9, 10]);
    });

    it("refuses a move into the missing hour that would turn the slot round", () => {
      const task = slot(new Date(2027, 2, 27, 2, 30), new Date(2027, 2, 27, 3, 0));
      expect(dragResult({ task, mode: "move", days: 1 })).toBeUndefined();
    });
  });
});

describe("clampDragDays", () => {
  it("keeps one day of a moved span inside the window", () => {
    const task = daysSlot(3, 5);
    expect(clamp(task, "move", -20)).toBe(-5);
    expect(clamp(task, "move", 100)).toBe(38);
    expect(clamp(task, "move", 4)).toBe(4);
  });

  it("moves a due date inside the window", () => {
    expect(clamp(due, "move", -20)).toBe(-7);
    expect(clamp(due, "move", 100)).toBe(34);
  });

  it("keeps one day of the span when an edge is dragged", () => {
    const task = daysSlot(3, 5);
    expect(clamp(task, "end", -9)).toBe(-2);
    expect(clamp(task, "start", 9)).toBe(2);
    expect(clamp(task, "end", 4)).toBe(4);
    expect(clamp(task, "start", -2)).toBe(-2);
  });

  it("keeps a day inside the window when the other end is outside it", () => {
    expect(clamp(daysSlot(-3, 2), "end", -5)).toBe(-2);
    expect(clamp(daysSlot(40, 45), "start", 5)).toBe(1);
  });

  it("gives a plain zero when no step is left", () => {
    expect(clamp(daysSlot(-3, 0), "end", -5)).toBe(0);
    expect(clamp(daysSlot(-3, 0), "move", -5)).toBe(0);
  });

  it("stops one step before the end would not be after the start", () => {
    const task = slot(new Date(2026, 11, 7, 17), new Date(2026, 11, 9, 9));
    expect(clamp(task, "start", 2)).toBe(1);
    expect(clamp(task, "end", -2)).toBe(-1);
  });

  it("always gives an edge drag that can be saved, or zero", () => {
    const task = slot(new Date(2026, 11, 7, 17), new Date(2026, 11, 9, 9));
    for (const mode of ["start", "end"] as const) {
      for (let days = -10; days <= 10; days++) {
        const clamped = clamp(task, mode, days);
        expect(clamped === 0 || dragResult({ task, mode, days: clamped }) !== undefined).toBe(true);
      }
    }
  });
});
