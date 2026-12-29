export type TimelineZoom = "day" | "week" | "month";

/** Per zoom: the days on screen, how far ‹ and › move, and how many days before today the window starts. */
export const TIMELINE_ZOOMS: Record<TimelineZoom, { days: number; step: number; lead: number }> = {
  day: { days: 14, step: 7, lead: 3 },
  week: { days: 42, step: 28, lead: 3 },
  month: { days: 182, step: 91, lead: 14 },
};

/** `start` is a local midnight. */
export type TimelineWindow = { start: Date; days: number };

const MS_PER_DAY = 86400000;

export function startOfLocalDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

/** Adds local calendar days and keeps the time of day, across a clock change too. */
export function addDays(date: Date, days: number): Date {
  const result = new Date(date);
  result.setDate(result.getDate() + days);
  return result;
}

/** Whole local calendar days from `from` to `to`, whatever their times of day. */
export function diffDays(from: Date, to: Date): number {
  return Math.round(
    (Date.UTC(to.getFullYear(), to.getMonth(), to.getDate()) -
      Date.UTC(from.getFullYear(), from.getMonth(), from.getDate())) /
      MS_PER_DAY,
  );
}

export function todayWindow(zoom: TimelineZoom, now: Date): TimelineWindow {
  const { days, lead } = TIMELINE_ZOOMS[zoom];
  return { start: addDays(startOfLocalDay(now), -lead), days };
}

export function moveWindow(window: TimelineWindow, zoom: TimelineZoom, direction: -1 | 1): TimelineWindow {
  return { ...window, start: addDays(window.start, direction * TIMELINE_ZOOMS[zoom].step) };
}

/** The same first day, with the zoom's number of days. */
export function zoomWindow(window: TimelineWindow, zoom: TimelineZoom): TimelineWindow {
  return { start: window.start, days: TIMELINE_ZOOMS[zoom].days };
}

export function windowLastDay(window: TimelineWindow): Date {
  return addDays(window.start, window.days - 1);
}

function windowDays(window: TimelineWindow): Array<{ index: number; date: Date }> {
  return Array.from({ length: window.days }, (_, index) => ({ index, date: addDays(window.start, index) }));
}

/** The labelled days: every day, every Monday, or the first of each month. */
export function windowTicks(window: TimelineWindow, zoom: TimelineZoom): Array<{ index: number; date: Date }> {
  const days = windowDays(window);
  if (zoom === "day") return days;
  if (zoom === "week") return days.filter(({ date }) => date.getDay() === 1);
  return days.filter(({ date }) => date.getDate() === 1);
}

/** The first visible day of each month. */
export function windowMonths(window: TimelineWindow): Array<{ index: number; date: Date }> {
  return windowDays(window).filter(({ index, date }) => index === 0 || date.getDate() === 1);
}

export function isWeekend(date: Date): boolean {
  return date.getDay() === 0 || date.getDay() === 6;
}
