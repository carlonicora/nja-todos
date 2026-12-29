import type { TaskInterface } from "../data/TaskInterface";
import { taskSpan, TaskSpan } from "./taskSpan";
import { diffDays, TimelineWindow } from "./timelineWindow";

/** A bar is never drawn narrower than this, so its name can be read. */
export const MIN_BAR_WIDTH = 160;
/** Under this width on screen, the real span gets no edge handles. */
export const MIN_HANDLE_SPAN = 24;

/** Two neighbours touch at the same pixel: widths are fractions, so the comparison forgives rounding. */
const ROUNDING = 0.01;

export type BarLayout = {
  task: TaskInterface;
  span: TaskSpan;
  /** The drawn bar, px from the grid's start. */
  left: number;
  width: number;
  /** The real days, px from the grid's start, clipped to the window. */
  spanLeft: number;
  spanWidth: number;
  lane: number;
  clippedStart: boolean;
  clippedEnd: boolean;
};

function placeBar(task: TaskInterface, window: TimelineWindow, dayWidth: number): Omit<BarLayout, "lane"> | undefined {
  const span = taskSpan(task);
  if (!span) return undefined;

  const first = diffDays(window.start, span.startDay);
  const last = diffDays(window.start, span.endDay);
  if (last < 0 || first >= window.days) return undefined;

  const startIndex = Math.max(first, 0);
  const endIndex = Math.min(last, window.days - 1);
  const spanLeft = startIndex * dayWidth;
  const spanWidth = (endIndex - startIndex + 1) * dayWidth;
  const width = Math.max(spanWidth, MIN_BAR_WIDTH);
  // Past the right edge the bar grows to the left of its span instead, and keeps its width.
  const overflows = spanLeft + width > window.days * dayWidth;
  const left = overflows ? Math.max(0, spanLeft + spanWidth - width) : spanLeft;

  return {
    task,
    span,
    left,
    width,
    spanLeft,
    spanWidth,
    clippedStart: first < 0,
    clippedEnd: last >= window.days,
  };
}

/** When a task starts: the time of day counts, and a due date is its whole day. */
const startTime = ({ task, span }: { task: TaskInterface; span: TaskSpan }): number =>
  (span.kind === "slot" ? (task.startsAt ?? span.startDay) : span.startDay).getTime();

/** The bars of one row, by start then name, each on the first lane where its drawn box fits. */
export function layoutRow(params: { tasks: TaskInterface[]; window: TimelineWindow; dayWidth: number }): {
  bars: BarLayout[];
  lanes: number;
} {
  const placed = params.tasks
    .map((task) => placeBar(task, params.window, params.dayWidth))
    .filter((bar) => bar !== undefined)
    .sort((a, b) => startTime(a) - startTime(b) || a.task.name.localeCompare(b.task.name));

  const laneEnds: number[] = [];
  const bars = placed.map((bar) => {
    const free = laneEnds.findIndex((end) => bar.left >= end - ROUNDING);
    const lane = free === -1 ? laneEnds.length : free;
    laneEnds[lane] = bar.left + bar.width;
    return { ...bar, lane };
  });

  return { bars, lanes: laneEnds.length };
}
