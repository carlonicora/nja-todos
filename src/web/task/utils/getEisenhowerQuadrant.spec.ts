import { afterEach, describe, expect, it, vi } from "vitest";
import { getEisenhowerQuadrant } from "./getEisenhowerQuadrant";

// The helper is pure: "today" is the `now` argument, never the clock.
let today = new Date("2026-03-30T00:00:00");
function mockToday(dateStr: string) {
  today = new Date(dateStr + "T00:00:00");
}
const quadrant = (priority: string | undefined, dueDate: Date | undefined) =>
  getEisenhowerQuadrant(priority, dueDate, today);

describe("getEisenhowerQuadrant", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("reads today from `now`, never from the clock", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2030-01-01T00:00:00"));
    const now = new Date("2026-03-30T00:00:00"); // Monday

    expect(getEisenhowerQuadrant("high", new Date("2026-03-31"), now)).toBe("do");
    expect(getEisenhowerQuadrant("high", new Date("2026-04-03"), now)).toBe("defer");
  });

  describe("quadrant mapping", () => {
    it("returns 'do' for high priority + urgent due date", () => {
      mockToday("2026-03-30"); // Monday
      const result = quadrant("high", new Date("2026-03-31")); // Tuesday = 1 biz day
      expect(result).toBe("do");
    });

    it("returns 'defer' for high priority + no due date", () => {
      const result = quadrant("high", undefined);
      expect(result).toBe("defer");
    });

    it("returns 'defer' for high priority + due date > 3 biz days", () => {
      mockToday("2026-03-30"); // Monday
      const result = quadrant("high", new Date("2026-04-03")); // Friday = 4 biz days
      expect(result).toBe("defer");
    });

    it("returns 'delegate' for non-high priority + urgent due date", () => {
      mockToday("2026-03-30"); // Monday
      const result = quadrant("medium", new Date("2026-03-31"));
      expect(result).toBe("delegate");
    });

    it("returns 'delegate' for low priority + urgent due date", () => {
      mockToday("2026-03-30"); // Monday
      const result = quadrant("low", new Date("2026-04-01")); // Wed = 2 biz days
      expect(result).toBe("delegate");
    });

    it("returns 'delete' for non-high priority + no due date", () => {
      const result = quadrant("medium", undefined);
      expect(result).toBe("delete");
    });

    it("returns 'delete' for empty priority + no due date", () => {
      const result = quadrant("", undefined);
      expect(result).toBe("delete");
    });

    it("returns 'delete' for undefined priority + no due date", () => {
      const result = quadrant(undefined, undefined);
      expect(result).toBe("delete");
    });
  });

  describe("business day calculation", () => {
    it("skips weekends: Friday + 3 biz days = Wednesday", () => {
      mockToday("2026-03-27"); // Friday
      const result = quadrant("low", new Date("2026-04-01")); // Wed = exactly 3 biz days
      expect(result).toBe("delegate"); // urgent + not important
    });

    it("due date on weekend is still within range if Monday is within range", () => {
      mockToday("2026-03-27"); // Friday
      const result = quadrant("high", new Date("2026-03-28")); // Saturday
      expect(result).toBe("do"); // urgent + important
    });

    it("boundary: due date exactly on 3rd biz day is urgent", () => {
      mockToday("2026-03-30"); // Monday
      const result = quadrant("high", new Date("2026-04-02")); // Thursday = exactly 3rd biz day
      expect(result).toBe("do");
    });

    it("boundary: due date on 4th biz day is NOT urgent", () => {
      mockToday("2026-03-30"); // Monday
      const result = quadrant("high", new Date("2026-04-03")); // Friday = 4th biz day
      expect(result).toBe("defer");
    });
  });

  // Run under the default zone and under TZ=America/New_York, where the model's UTC-midnight due date
  // (`new Date("YYYY-MM-DD")`) is the evening before in local time.
  describe("time zones west of UTC", () => {
    it("reads the due date's calendar day, not the local day of its UTC-midnight instant", () => {
      const monday = new Date(2026, 10, 23, 9, 0); // Monday 23 Nov 2026, local morning
      expect(getEisenhowerQuadrant("high", new Date("2026-11-27"), monday)).toBe("defer"); // Friday = 4th biz day
      expect(getEisenhowerQuadrant("high", new Date("2026-11-26"), monday)).toBe("do"); // Thursday = 3rd biz day
    });

    it("counts from today's local calendar day, late in the evening too", () => {
      const friday = new Date(2026, 10, 27, 23, 30); // Friday 27 Nov 2026, late evening
      expect(getEisenhowerQuadrant("high", new Date("2026-12-03"), friday)).toBe("defer"); // Thursday = 4th biz day
      expect(getEisenhowerQuadrant("high", new Date("2026-12-02"), friday)).toBe("do"); // Wednesday = 3rd biz day
    });
  });

  describe("past due dates", () => {
    it("past due date is always urgent", () => {
      mockToday("2026-03-30");
      const result = quadrant("high", new Date("2026-03-20"));
      expect(result).toBe("do");
    });

    it("due date equal to today is urgent", () => {
      mockToday("2026-03-30");
      const result = quadrant("high", new Date("2026-03-30"));
      expect(result).toBe("do");
    });

    it("past due date with low priority is delegate", () => {
      mockToday("2026-03-30");
      const result = quadrant("low", new Date("2026-01-01"));
      expect(result).toBe("delegate");
    });
  });
});
