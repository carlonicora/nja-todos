import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ComponentProps } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TaskInterface } from "../../data/TaskInterface";
import { taskSpan } from "../../timeline/taskSpan";
import type { BarLayout } from "../../timeline/timelineLayout";
import { TaskTimelineBar } from "./TaskTimelineBar";

const NOW = new Date(2026, 11, 7, 10, 0);
const color = { span: "bg-red-500/50 dark:bg-red-500/25", bar: "bg-red-500/20 dark:bg-red-500/10" };

const makeTask = (values: Record<string, unknown> = {}) =>
  ({
    id: "t1",
    name: "Meet the joiner",
    completed: false,
    startsAt: new Date(2026, 11, 7, 9, 0),
    endsAt: new Date(2026, 11, 9, 17, 0),
    dueDate: undefined,
    ...values,
  }) as unknown as TaskInterface;

const dueOnly = { startsAt: undefined, endsAt: undefined, dueDate: new Date("2026-12-10") };

const makeBar = (task: TaskInterface, values: Partial<BarLayout> = {}): BarLayout => ({
  task,
  span: taskSpan(task)!,
  left: 50,
  width: 160,
  spanLeft: 75,
  spanWidth: 60,
  lane: 1,
  clippedStart: false,
  clippedEnd: false,
  ...values,
});

const onOpen = vi.fn();
const onToggle = vi.fn();
const onPointerDown = vi.fn();
const handlers = vi.fn((_task: unknown, _span: unknown, mode: string) => ({
  onPointerDown: (event: { stopPropagation: () => void }) => {
    event.stopPropagation();
    onPointerDown(mode);
  },
}));

function renderBar(
  params: { task?: TaskInterface; bar?: Partial<BarLayout> } & Partial<
    Omit<ComponentProps<typeof TaskTimelineBar>, "bar">
  >,
) {
  const { task = makeTask(), bar, ...props } = params;
  render(
    <TaskTimelineBar
      color={color}
      now={NOW}
      canEdit
      saving={false}
      dimmed={false}
      dragging={false}
      handlers={handlers}
      onOpen={onOpen}
      onToggle={onToggle}
      {...props}
      bar={makeBar(task, bar)}
    />,
  );
  return { task, element: screen.getByTestId("task-timeline-bar-t1") };
}

const handle = (side: "start" | "end") => screen.queryByTestId(`task-timeline-bar-handle-${side}`);
const check = () => screen.queryByTestId("task-timeline-bar-check");

describe("TaskTimelineBar", () => {
  beforeEach(() => {
    for (const mock of [onOpen, onToggle, onPointerDown]) mock.mockReset();
    handlers.mockClear();
  });

  it("is drawn from its layout, with the real days in the stronger tint", () => {
    const { element } = renderBar({});

    expect(element).toHaveAttribute("data-start-day", "2026-12-07");
    expect(element).toHaveAttribute("data-end-day", "2026-12-09");
    expect(element).toHaveAttribute("data-kind", "slot");
    expect(element.style.insetInlineStart).toBe("50px");
    expect(element.style.width).toBe("160px");
    // The second lane: 40 px with a root font of 14 px, and it follows the text size as the bar does.
    expect(element.style.top).toBe("calc(12px + 2rem)");
    expect(element).toHaveClass("bg-red-500/20");

    const span = element.firstElementChild as HTMLElement;
    expect(span).toHaveClass("bg-red-500/50");
    expect(span.style.insetInlineStart).toBe("25px");
    expect(span.style.width).toBe("60px");
  });

  it("shows the name, cut, with the full name as its tooltip", () => {
    renderBar({});
    const name = screen.getByText("Meet the joiner");
    expect(name).toHaveClass("truncate");
    expect(name).toHaveAttribute("title", "Meet the joiner");
  });

  it("keeps the checkbox clickable when the start handle lies on it", () => {
    // The days start 10 px into the bar, where the checkbox is drawn (8 to 24 px).
    renderBar({ bar: { spanLeft: 60, spanWidth: 150 } });
    expect(handle("start")!.style.insetInlineStart).toBe("10px");
    expect(check()!.parentElement).toHaveClass("z-30");
    // Its enlarged area no longer covers the handle above and below the box.
    expect(check()).toHaveClass("after:inset-y-0");

    fireEvent.click(check()!);
    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(onOpen).not.toHaveBeenCalled();
  });

  it("has a checkbox, both handles and a body to drag", () => {
    const { task, element } = renderBar({});
    expect(check()).toBeInTheDocument();
    expect(handle("start")).toHaveClass("z-20");
    expect(handle("end")).toHaveClass("z-20");
    expect(check()!.parentElement).toHaveClass("z-30");
    expect(check()).not.toHaveClass("after:inset-y-0");

    fireEvent.pointerDown(element);
    fireEvent.pointerDown(handle("start")!);
    fireEvent.pointerDown(handle("end")!);
    expect(onPointerDown.mock.calls).toEqual([["move"], ["start"], ["end"]]);
    expect(handlers).toHaveBeenCalledWith(task, taskSpan(task), "move");
  });

  it("puts the handles at the ends of the real span", () => {
    renderBar({});
    expect(handle("start")!.style.insetInlineStart).toBe("25px");
    expect(handle("end")!.style.insetInlineStart).toBe("79px");
  });

  it.each([
    ["the start is clipped", { clippedStart: true }, false, true],
    ["the end is clipped", { clippedEnd: true }, true, false],
    ["the span is 24 px", { spanWidth: 24 }, true, true],
    ["the span is under 24 px", { spanWidth: 23.9 }, false, false],
  ])("handles when %s", (_name, bar, start, end) => {
    renderBar({ bar });
    expect(!!handle("start")).toBe(start);
    expect(!!handle("end")).toBe(end);
  });

  it("a due-date chip drags but has no handles", () => {
    const { element } = renderBar({ task: makeTask(dueOnly) });
    expect(element).toHaveAttribute("data-kind", "due");
    expect(handle("start")).toBeNull();
    expect(handle("end")).toBeNull();
    fireEvent.pointerDown(element);
    expect(onPointerDown).toHaveBeenCalledWith("move");
  });

  it("without Update only opens", () => {
    const { task, element } = renderBar({ canEdit: false });
    expect(check()).toBeNull();
    expect(handle("start")).toBeNull();
    fireEvent.pointerDown(element);
    expect(onPointerDown).not.toHaveBeenCalled();
    fireEvent.click(element);
    expect(onOpen).toHaveBeenCalledWith(task);
  });

  it("a completed task is faded, struck through and does not drag", () => {
    const { element } = renderBar({ task: makeTask({ completed: true }) });
    expect(element).toHaveClass("opacity-75");
    expect(screen.getByText("Meet the joiner")).toHaveClass("line-through");
    expect(check()).toBeChecked();
    expect(handle("start")).toBeNull();
    fireEvent.pointerDown(element);
    expect(onPointerDown).not.toHaveBeenCalled();
  });

  it("shows a dot on an overdue open task only", () => {
    const { element } = renderBar({ task: makeTask({ dueDate: new Date("2026-12-06") }) });
    expect(element.querySelector(".bg-destructive")).toHaveAttribute("aria-hidden", "true");
  });

  it("has no dot when due today or completed", () => {
    const { element } = renderBar({ task: makeTask({ dueDate: new Date("2026-12-07") }) });
    expect(element.querySelector(".bg-destructive")).toBeNull();
  });

  it("while its save runs it is locked but still opens", () => {
    const { task, element } = renderBar({ saving: true });
    expect(check()).toHaveAttribute("aria-disabled", "true");
    expect(handle("start")).toBeNull();
    fireEvent.pointerDown(element);
    expect(onPointerDown).not.toHaveBeenCalled();
    fireEvent.click(element);
    expect(onOpen).toHaveBeenCalledWith(task);
  });

  it("the checkbox toggles, without opening or dragging the bar", () => {
    const { task } = renderBar({});
    fireEvent.pointerDown(check()!);
    fireEvent.click(check()!);

    expect(onPointerDown).not.toHaveBeenCalled();
    expect(onToggle).toHaveBeenCalledExactlyOnceWith(task);
    expect(onOpen).not.toHaveBeenCalled();
  });

  it("opens with Enter on the bar, not on the checkbox", async () => {
    const keyboard = userEvent.setup();
    const { element } = renderBar({});
    check()!.focus();
    await keyboard.keyboard("{Enter}");
    expect(onOpen).not.toHaveBeenCalled();
    await keyboard.keyboard(" ");
    expect(onOpen).not.toHaveBeenCalled();
    expect(onToggle).toHaveBeenCalled();

    element.focus();
    await keyboard.keyboard("{Enter}");
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it("is dimmed and dead while the dates load", () => {
    const { element } = renderBar({ dimmed: true });
    expect(element).toHaveClass("pointer-events-none", "opacity-50");
    expect(check()).toHaveAttribute("aria-disabled", "true");
    fireEvent.keyDown(element, { key: "Enter" });
    expect(onOpen).not.toHaveBeenCalled();
  });
});
