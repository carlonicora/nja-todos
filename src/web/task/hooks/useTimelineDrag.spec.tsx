import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TaskInterface } from "../data/TaskInterface";
import { taskSpan } from "../timeline/taskSpan";
import { useTimelineDrag } from "./useTimelineDrag";

const task = {
  id: "t1",
  startsAt: new Date(2026, 11, 7, 9, 0),
  endsAt: new Date(2026, 11, 9, 17, 0),
} as unknown as TaskInterface;
const span = taskSpan(task)!;
const timelineWindow = { start: new Date(2026, 11, 4), days: 42 };

const onDrop = vi.fn();
const onPressChange = vi.fn();
let hook: ReturnType<typeof useTimelineDrag>;

function Harness() {
  hook = useTimelineDrag({ dayWidth: 25, window: timelineWindow, onDrop, onPressChange });
  return (
    <div data-testid="body" {...hook.handlers(task, span, "move")}>
      <div data-testid="start" {...hook.handlers(task, span, "start")} />
      <div data-testid="end" {...hook.handlers(task, span, "end")} />
    </div>
  );
}

const press = (id = "body", init = {}) =>
  fireEvent.pointerDown(screen.getByTestId(id), {
    pointerId: 1,
    pointerType: "mouse",
    button: 0,
    clientX: 100,
    ...init,
  });
const moveBy = (x: number, y = 0) =>
  fireEvent.pointerMove(window, { pointerId: 1, buttons: 1, clientX: 100 + x, clientY: y });
const release = (x = 0) => fireEvent.pointerUp(window, { pointerId: 1, clientX: 100 + x });

describe("useTimelineDrag", () => {
  let capture: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    onDrop.mockReset();
    onPressChange.mockReset();
    capture = vi.spyOn(Element.prototype, "setPointerCapture").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.useRealTimers();
    document.dir = "";
    vi.restoreAllMocks();
  });

  it("follows the pointer by whole days and drops there", () => {
    render(<Harness />);
    press();
    moveBy(60);
    expect(hook.drag).toEqual({ taskId: "t1", mode: "move", days: 2 });

    release(60);
    expect(onDrop).toHaveBeenCalledExactlyOnceWith(task, "move", 2);
    expect(hook.drag).toBeUndefined();
    expect(hook.wasDragged()).toBe(true);
    expect(hook.wasDragged()).toBe(false);
  });

  it("takes a move under 4 px as a click", () => {
    render(<Harness />);
    press();
    moveBy(3);
    release(3);

    expect(onDrop).not.toHaveBeenCalled();
    expect(onPressChange.mock.calls).toEqual([[true], [false]]);
    expect(hook.wasDragged()).toBe(false);
  });

  it.each([
    ["a touch", { pointerType: "touch" }],
    ["another button", { button: 2 }],
  ])("starts nothing for %s", (_name, init) => {
    render(<Harness />);
    press("body", init);
    moveBy(60);
    release(60);

    expect(hook.drag).toBeUndefined();
    expect(onDrop).not.toHaveBeenCalled();
  });

  it("is cancelled by Escape, and the click that follows does not count", () => {
    render(<Harness />);
    press();
    moveBy(60);
    fireEvent.keyDown(window, { key: "Escape" });

    expect(hook.drag).toBeUndefined();
    release(60);
    expect(onDrop).not.toHaveBeenCalled();
    expect(hook.wasDragged()).toBe(true);
    expect(hook.wasDragged()).toBe(false);
  });

  it.each(["release", "Escape"])("forgets a drag ended by %s whose click never came", (ending) => {
    vi.useFakeTimers();
    render(<Harness />);
    press();
    moveBy(60);
    if (ending === "Escape") fireEvent.keyDown(window, { key: "Escape" });
    release(60);
    vi.advanceTimersByTime(0);

    expect(hook.wasDragged()).toBe(false);
  });

  it("forgets the last drag on the next press", () => {
    render(<Harness />);
    press();
    moveBy(60);
    release(60);
    press("body", { pointerType: "touch" });

    expect(hook.wasDragged()).toBe(false);
  });

  it("says when a press starts and ends, before any movement", () => {
    render(<Harness />);
    press();
    expect(onPressChange.mock.calls).toEqual([[true]]);
    moveBy(60);
    release(60);
    expect(onPressChange.mock.calls).toEqual([[true], [false]]);
    expect(onDrop.mock.invocationCallOrder[0]).toBeLessThan(onPressChange.mock.invocationCallOrder[1]);

    press();
    moveBy(60);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onPressChange.mock.calls.slice(2)).toEqual([[true], [false]]);
  });

  it("starts only the handle's drag when a handle is pressed", () => {
    render(<Harness />);
    press("start");
    moveBy(-60);
    expect(hook.drag).toEqual({ taskId: "t1", mode: "start", days: -2 });
    release(-60);
    expect(onDrop).toHaveBeenCalledExactlyOnceWith(task, "start", -2);
  });

  it("captures the pointer only once the drag has started", () => {
    render(<Harness />);
    press();
    expect(capture).not.toHaveBeenCalled();
    moveBy(10);
    moveBy(20);
    expect(capture).toHaveBeenCalledExactlyOnceWith(1);
    expect(capture.mock.contexts[0]).toBe(screen.getByTestId("body"));
  });

  it("holds the page still under a pen, and only while it is pressed on a bar", () => {
    render(<Harness />);
    // fireEvent answers false when the event was prevented.
    const pans = () => fireEvent.touchMove(document.body);
    expect(pans()).toBe(true);
    press("body", { pointerType: "touch" });
    expect(pans()).toBe(true);
    press("body", { pointerType: "pen" });
    expect(pans()).toBe(false);
    moveBy(60);
    release(60);
    expect(onDrop).toHaveBeenCalledTimes(1);
    expect(pans()).toBe(true);
  });

  it("starts nothing on Ctrl and a click, the context menu of a Mac", () => {
    render(<Harness />);
    press("body", { ctrlKey: true });
    moveBy(60);
    release(60);
    expect(onPressChange).not.toHaveBeenCalled();
    expect(onDrop).not.toHaveBeenCalled();
  });

  it("lets go, without a drop, when the pointer moves with no button held", () => {
    render(<Harness />);
    press();
    moveBy(60);
    fireEvent.pointerMove(window, { pointerId: 1, buttons: 0, clientX: 220 });
    expect(hook.drag).toBeUndefined();
    expect(onPressChange).toHaveBeenLastCalledWith(false);
    release(120);
    expect(onDrop).not.toHaveBeenCalled();
  });

  it("stops where the drag may go no further", () => {
    render(<Harness />);
    press();
    moveBy(-1000);
    // The last day of the span stays on the window's first day.
    expect(hook.drag?.days).toBe(-5);
    release(-1000);

    press("end");
    moveBy(-1000);
    expect(hook.drag?.days).toBe(-2);
  });

  it("drops nothing on the day it started from", () => {
    render(<Harness />);
    press();
    moveBy(60);
    moveBy(5);
    release(5);

    expect(onDrop).not.toHaveBeenCalled();
    expect(hook.wasDragged()).toBe(true);
  });

  it("follows the pointer the other way in a right-to-left page", () => {
    document.dir = "rtl";
    render(<Harness />);
    press();
    moveBy(-60);

    expect(hook.drag?.days).toBe(2);
  });

  it("drops nothing when the browser takes the pointer or the view goes away", () => {
    const view = render(<Harness />);
    press();
    moveBy(60);
    act(() => void fireEvent.pointerCancel(window, { pointerId: 1 }));
    expect(hook.drag).toBeUndefined();

    press();
    moveBy(60);
    view.unmount();
    release(60);
    expect(onDrop).not.toHaveBeenCalled();
    expect(onPressChange).toHaveBeenLastCalledWith(false);
  });
});
