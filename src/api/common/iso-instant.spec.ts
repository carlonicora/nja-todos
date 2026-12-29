import { describe, expect, it } from "vitest";
import { isoInstant } from "./iso-instant";

describe("isoInstant", () => {
  it("reads a value without an offset as UTC", () => {
    const expected = Date.UTC(2026, 11, 7, 9, 30);
    expect(isoInstant("2026-12-07T09:30:00")).toBe(expected);
    expect(isoInstant("2026-12-07T09:30:00Z")).toBe(expected);
    expect(isoInstant("2026-12-07T10:30:00+01:00")).toBe(expected);
    expect(isoInstant("2026-12-07T10:30:00+0100")).toBe(expected);
    expect(isoInstant("2026-12-07T10:30:00+01")).toBe(expected);
    expect(isoInstant("2026-12-07")).toBe(Date.UTC(2026, 11, 7));
    expect(isoInstant("2026-12-07 09:30:00")).toBe(expected);
    expect(isoInstant(new Date(0))).toBe(0);
  });

  it.each([
    ["20261207T093000Z", Date.UTC(2026, 11, 7, 9, 30)],
    ["20261207T0930", Date.UTC(2026, 11, 7, 9, 30)],
    ["2026-12-07T09Z", Date.UTC(2026, 11, 7, 9)],
    ["2026-12-07T09.5Z", Date.UTC(2026, 11, 7, 9, 30)],
    ["2026-12-07T09:30:00,5Z", Date.UTC(2026, 11, 7, 9, 30, 0, 500)],
    ["2026-12-07T09:30:00.123Z", Date.UTC(2026, 11, 7, 9, 30, 0, 123)],
    ["2026-12-07T04:30:00-05:00", Date.UTC(2026, 11, 7, 9, 30)],
    ["2026-W50-1", Date.UTC(2026, 11, 7)],
    ["2026-W01-1", Date.UTC(2025, 11, 29)],
    ["2027-W01", Date.UTC(2027, 0, 4)],
    ["2026-W53-1", Date.UTC(2026, 11, 28)],
    ["2026-12-07T24:00Z", Date.UTC(2026, 11, 8)],
    ["2026-341", Date.UTC(2026, 11, 7)],
    ["2026341T0930Z", Date.UTC(2026, 11, 7, 9, 30)],
    ["+2026-12-07T", Date.UTC(2026, 11, 7)],
  ])("reads the ISO form %s", (value, expected) => {
    expect(isoInstant(value)).toBe(expected);
  });

  it("counts whole milliseconds, as they are stored", () => {
    const nine = Date.UTC(2026, 11, 7, 9);
    expect(isoInstant("2026-12-07T09:00:00.0001Z")).toBe(nine);
    expect(isoInstant("2026-12-07T09:00:00.0009Z")).toBe(nine);
    for (let ms = 0; ms < 1000; ms++)
      expect(isoInstant(`2026-12-07T09:00:00.${String(ms).padStart(3, "0")}Z`)).toBe(nine + ms);
  });

  it("is not a number for anything else", () => {
    expect(isoInstant("tomorrow")).toBeNaN();
    expect(isoInstant("")).toBeNaN();
    expect(isoInstant("2026-02-29")).toBeNaN();
    expect(isoInstant("2026-366")).toBeNaN();
    for (const value of ["2026-13-01T09:00Z", "2026-00-01", "2026-12-32", "2026-W99-1", "2027-W53-1", "2026-W00-1"])
      expect(isoInstant(value), value).toBeNaN();
    for (const time of ["99:00", "24:01", "09:75", "09:30:61", "09:30+25:00", "09:30+01:75"])
      expect(isoInstant(`2026-12-07T${time}`), time).toBeNaN();
  });
});
