import { afterEach, describe, expect, it, vi } from "vitest";
import { changeSlot } from "./taskSlot";

// One test per row of the editor table (timeline design §9).
describe("changeSlot", () => {
  // Spec files share a worker: the next file must not load in a stubbed zone.
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  const startsAt = new Date(2026, 11, 7, 9);
  const endsAt = new Date(2026, 11, 7, 11);
  const full = { startsAt, endsAt };

  it("fills End one hour after Start", () => {
    expect(changeSlot({ previous: {}, field: "startsAt", value: startsAt, endInError: false })).toEqual({
      slot: { startsAt, endsAt: new Date(2026, 11, 7, 10) },
      endError: false,
    });
  });

  it("fills Start one hour before End", () => {
    expect(changeSlot({ previous: {}, field: "endsAt", value: endsAt, endInError: false })).toEqual({
      slot: { startsAt: new Date(2026, 11, 7, 10), endsAt },
      endError: false,
    });
  });

  it("moves End with Start, by the same days and the same time of day", () => {
    const value = new Date(2026, 11, 9, 10);
    expect(changeSlot({ previous: full, field: "startsAt", value, endInError: false })).toEqual({
      slot: { startsAt: value, endsAt: new Date(2026, 11, 9, 12) },
      endError: false,
    });
  });

  it("sets End one hour after Start when a clock change leaves the moved End before it", () => {
    vi.stubEnv("TZ", "Europe/Rome");
    expect(new Date(2027, 2, 29).getTimezoneOffset()).toBe(-120);

    // 25 October 2026 has two 02:30s. Start is the second one; the moved End, 02:45, is read as the first.
    const value = new Date("2026-10-25T01:30:00Z");
    const previous = { startsAt: new Date(2026, 9, 24, 2, 30), endsAt: new Date(2026, 9, 24, 2, 45) };
    expect(changeSlot({ previous, field: "startsAt", value, endInError: false })).toEqual({
      slot: { startsAt: value, endsAt: new Date("2026-10-25T02:30:00Z") },
      endError: false,
    });
  });

  it("does not add the missing hour to End when only the way there crosses it", () => {
    vi.stubEnv("TZ", "Europe/Rome");
    const previous = { startsAt: new Date(2027, 2, 27, 2, 0), endsAt: new Date(2027, 2, 27, 2, 30) };
    const value = new Date(2027, 2, 28, 3, 0);
    expect(changeSlot({ previous, field: "startsAt", value, endInError: false }).slot.endsAt).toEqual(
      new Date(2027, 2, 28, 3, 30),
    );
  });

  it("changes only End when it is still after Start", () => {
    const value = new Date(2026, 11, 8, 9);
    expect(changeSlot({ previous: full, field: "endsAt", value, endInError: false })).toEqual({
      slot: { startsAt, endsAt: value },
      endError: false,
    });
  });

  it("keeps an End that is not after Start and reports it", () => {
    const before = new Date(2026, 11, 7, 8);
    expect(changeSlot({ previous: full, field: "endsAt", value: before, endInError: false })).toEqual({
      slot: { startsAt, endsAt: before },
      endError: true,
    });
    expect(changeSlot({ previous: full, field: "endsAt", value: startsAt, endInError: false }).endError).toBe(true);
  });

  it("sets End one hour after Start when Start changes while End is in error", () => {
    const value = new Date(2026, 11, 9, 10);
    const previous = { startsAt, endsAt: new Date(2026, 11, 7, 8) };
    expect(changeSlot({ previous, field: "startsAt", value, endInError: true })).toEqual({
      slot: { startsAt: value, endsAt: new Date(2026, 11, 9, 11) },
      endError: false,
    });
  });

  it("clears both when either is cleared", () => {
    for (const field of ["startsAt", "endsAt"] as const) {
      expect(changeSlot({ previous: full, field, value: undefined, endInError: true })).toEqual({
        slot: {},
        endError: false,
      });
    }
  });
});
