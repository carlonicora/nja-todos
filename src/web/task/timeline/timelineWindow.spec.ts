import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  addDays,
  diffDays,
  isWeekend,
  moveWindow,
  startOfLocalDay,
  TimelineWindow,
  todayWindow,
  windowLastDay,
  windowMonths,
  windowTicks,
  zoomWindow,
} from "./timelineWindow";

const NOW = new Date(2026, 11, 7, 10, 5); // Monday 7 Dec 2026

describe("timeline window", () => {
  it("starts a few days before today, at local midnight, per zoom", () => {
    expect(todayWindow("week", NOW)).toEqual({ start: new Date(2026, 11, 4), days: 42 });
    expect(todayWindow("day", NOW)).toEqual({ start: new Date(2026, 11, 4), days: 14 });
    expect(todayWindow("month", NOW)).toEqual({ start: new Date(2026, 10, 23), days: 182 });
  });

  it("moves by the zoom's step and keeps the number of days", () => {
    const window: TimelineWindow = { start: new Date(2026, 11, 4), days: 42 };
    expect(moveWindow(window, "week", 1)).toEqual({ start: new Date(2027, 0, 1), days: 42 });
    expect(moveWindow({ ...window, days: 14 }, "day", -1)).toEqual({ start: new Date(2026, 10, 27), days: 14 });
    expect(moveWindow({ ...window, days: 182 }, "month", 1)).toEqual({ start: new Date(2027, 2, 5), days: 182 });
  });

  it("keeps the first day when the zoom changes", () => {
    const window = todayWindow("week", NOW);
    expect(zoomWindow(window, "month")).toEqual({ start: window.start, days: 182 });
  });

  it("gives the last day on screen", () => {
    expect(windowLastDay(todayWindow("week", NOW))).toEqual(new Date(2027, 0, 14));
  });

  it("ticks every Monday at the week zoom", () => {
    const ticks = windowTicks(todayWindow("week", NOW), "week");
    expect(ticks[0]).toEqual({ index: 3, date: new Date(2026, 11, 7) });
    expect(ticks.map((tick) => tick.index)).toEqual([3, 10, 17, 24, 31, 38]);
    expect(ticks.every((tick) => tick.date.getDay() === 1)).toBe(true);
  });

  it("ticks every day at the day zoom", () => {
    const ticks = windowTicks(todayWindow("day", NOW), "day");
    expect(ticks).toHaveLength(14);
    expect(ticks[13]).toEqual({ index: 13, date: new Date(2026, 11, 17) });
  });

  it("ticks the first of each month at the month zoom", () => {
    const ticks = windowTicks(todayWindow("month", NOW), "month");
    expect(ticks.map((tick) => tick.date)).toEqual([
      new Date(2026, 11, 1),
      new Date(2027, 0, 1),
      new Date(2027, 1, 1),
      new Date(2027, 2, 1),
      new Date(2027, 3, 1),
      new Date(2027, 4, 1),
    ]);
    expect(ticks[0].index).toBe(8);
  });

  it("gives the first visible day of each month", () => {
    expect(windowMonths(todayWindow("week", NOW))).toEqual([
      { index: 0, date: new Date(2026, 11, 4) },
      { index: 28, date: new Date(2027, 0, 1) },
    ]);
  });

  it("reads local midnight and weekends", () => {
    expect(startOfLocalDay(NOW)).toEqual(new Date(2026, 11, 7));
    expect([4, 5, 6, 7].map((day) => isWeekend(new Date(2026, 11, day)))).toEqual([false, true, true, false]);
  });

  describe("across a clock change (Europe/Rome)", () => {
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

    it("counts calendar days", () => {
      expect(diffDays(new Date(2027, 2, 27), new Date(2027, 2, 29))).toBe(2);
      expect(diffDays(new Date(2027, 2, 29), new Date(2027, 2, 27))).toBe(-2);
      expect(diffDays(new Date(2026, 9, 24, 23, 30), new Date(2026, 9, 26, 0, 15))).toBe(2);
    });

    it("keeps the time of day when days are added", () => {
      const moved = addDays(new Date(2027, 2, 27, 9, 30), 1);
      expect(moved).toEqual(new Date(2027, 2, 28, 9, 30));
      expect([moved.getDate(), moved.getHours(), moved.getMinutes()]).toEqual([28, 9, 30]);
    });
  });
});
