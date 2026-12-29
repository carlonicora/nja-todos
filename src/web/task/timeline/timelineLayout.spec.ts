import { describe, expect, it } from "vitest";
import type { TaskInterface } from "../data/TaskInterface";
import { layoutRow } from "./timelineLayout";
import type { TimelineWindow } from "./timelineWindow";

const WINDOW: TimelineWindow = { start: new Date(2026, 11, 4), days: 42 };

/** A slot from 09:00 on day `from` to 17:00 on day `to`, both counted from 1 December 2026. */
function slot(name: string, from: number, to: number): TaskInterface {
  return {
    id: name,
    name,
    startsAt: new Date(2026, 11, from, 9),
    endsAt: new Date(2026, 11, to, 17),
  } as unknown as TaskInterface;
}

const layout = (...tasks: TaskInterface[]) => layoutRow({ tasks, window: WINDOW, dayWidth: 25 });

describe("layoutRow", () => {
  it("places a short slot on its days and draws it at the minimum width", () => {
    const { bars, lanes } = layout(slot("a", 7, 9));
    expect(bars[0]).toMatchObject({
      spanLeft: 75,
      spanWidth: 75,
      left: 75,
      width: 160,
      lane: 0,
      clippedStart: false,
      clippedEnd: false,
    });
    expect(lanes).toBe(1);
  });

  it("draws a long slot as wide as its days", () => {
    expect(layout(slot("a", 7, 16)).bars[0]).toMatchObject({ left: 75, width: 250, spanWidth: 250 });
  });

  it("clips a slot that starts before the window", () => {
    expect(layout(slot("a", 1, 6)).bars[0]).toMatchObject({
      clippedStart: true,
      clippedEnd: false,
      spanLeft: 0,
      spanWidth: 75,
    });
  });

  it("clips a slot that ends after the window", () => {
    expect(layout(slot("a", 35, 60)).bars[0]).toMatchObject({
      clippedStart: false,
      clippedEnd: true,
      spanLeft: 775,
      spanWidth: 275,
      left: 775,
      width: 275,
    });
  });

  it("grows a chip on the last day to the left, keeping its width", () => {
    const chip = { id: "chip", name: "chip", dueDate: new Date("2027-01-14") } as unknown as TaskInterface;
    expect(layout(chip).bars[0]).toMatchObject({ spanLeft: 1025, spanWidth: 25, width: 160, left: 890 });
  });

  it("leaves out tasks outside the window and tasks without dates", () => {
    const undated = { id: "undated", name: "undated" } as unknown as TaskInterface;
    expect(layout(slot("before", 1, 3), slot("after", 46, 48), undated)).toEqual({ bars: [], lanes: 0 });
  });

  it("stacks bars whose drawn boxes overlap and reuses the first free lane", () => {
    // a is drawn 75..235, b 175..335, c starts at 250.
    const { bars, lanes } = layout(slot("a", 7, 7), slot("b", 11, 11), slot("c", 14, 14));
    expect(bars.map((bar) => [bar.task.id, bar.lane])).toEqual([
      ["a", 0],
      ["b", 1],
      ["c", 0],
    ]);
    expect(lanes).toBe(2);
  });

  it("keeps two bars that only touch on one lane, at any day width", () => {
    // At 25 px a day a is drawn 75..325 and b starts at 325.
    const tasks = [slot("a", 7, 16), slot("b", 17, 26), slot("c", 27, 40)];
    for (const dayWidth of [25, 966 / 42, 1000 / 42, 731.3 / 42])
      expect(layoutRow({ tasks, window: WINDOW, dayWidth }).lanes).toBe(1);
  });

  it("orders bars by start, then by name", () => {
    const { bars } = layout(slot("z", 7, 8), slot("late", 9, 9), slot("b", 7, 20));
    expect(bars.map((bar) => bar.task.id)).toEqual(["b", "z", "late"]);
  });

  it("puts the earlier of two slots of one day first, and a due date before both", () => {
    const at = (name: string, hour: number) =>
      ({
        id: name,
        name,
        startsAt: new Date(2026, 11, 7, hour),
        endsAt: new Date(2026, 11, 7, hour + 1),
      }) as unknown as TaskInterface;
    const chip = { id: "z chip", name: "z chip", dueDate: new Date("2026-12-07") } as unknown as TaskInterface;
    expect(layout(at("a", 14), at("b", 9), chip).bars.map((bar) => [bar.task.id, bar.lane])).toEqual([
      ["z chip", 0],
      ["b", 1],
      ["a", 2],
    ]);
  });
});
