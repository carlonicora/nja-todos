import { formatLocalDate } from "@carlonicora/nextjs-jsonapi/core";
import { describe, expect, it } from "vitest";
import { dueDateAsLocal, dueDateDay } from "./dueDate";

// Run under the default zone and under TZ=America/New_York: the model's due date is UTC midnight
// (`new Date("2026-11-27")`), which is the evening of 26 November in New York.
describe("due date calendar day", () => {
  const modelDueDate = new Date("2026-11-27");

  it("reads the day the API sent, in every time zone", () => {
    expect(dueDateDay(modelDueDate)).toBe("2026-11-27");
  });

  it("turns it into local midnight of the same day, for formatters and date pickers", () => {
    const local = dueDateAsLocal(modelDueDate);
    expect([local.getFullYear(), local.getMonth(), local.getDate()]).toEqual([2026, 10, 27]);
    expect([local.getHours(), local.getMinutes()]).toEqual([0, 0]);
    // What a picker hands back is saved through formatLocalDate: the same day goes back to the API.
    expect(formatLocalDate(local)).toBe("2026-11-27");
  });
});
