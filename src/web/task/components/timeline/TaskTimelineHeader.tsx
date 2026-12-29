"use client";

import { MicroLabel } from "@carlonicora/nextjs-jsonapi/components";
import { useDateFormatter } from "@carlonicora/nextjs-jsonapi/contexts";
import { MinusIcon, PlusIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { Ref, RefObject, Suspense, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  addDays,
  diffDays,
  isWeekend,
  TimelineWindow,
  TimelineZoom,
  windowMonths,
  windowTicks,
} from "../../timeline/timelineWindow";
import { TimelineIconButton } from "./TaskTimelineToolbar";

/** The first cell of every line of the grid. It stays in place while the grid scrolls sideways. */
export const LEFT_CELL =
  "bg-card sticky start-0 z-10 w-[240px] shrink-0 border-e px-4 py-2 max-md:w-[140px] max-md:px-2";
/** The dates' cell of every line. `isolate` keeps the bars below the left cell when the grid scrolls. */
export const LANES_CELL = "relative isolate min-w-0 flex-1";

/** The space inside today's pill, on both sides of its text (`px-2`), in pixels. */
const PILL_PADDING = 16;
/** The least space between two month names, in pixels. */
const MONTH_GAP = 4;

/** Today's place in the window, or undefined when it is outside. */
function todayIndexIn(window: TimelineWindow, now: Date): number | undefined {
  const index = diffDays(window.start, now);
  return index >= 0 && index < window.days ? index : undefined;
}

type TimelineBackgroundProps = {
  window: TimelineWindow;
  dayWidth: number;
  now: Date;
  /** The header's: it carries the today line's test id. */
  header?: boolean;
};

/** The shaded weekends and today's line, behind the content of a dates' cell. */
export function TimelineBackground({ window, dayWidth, now, header }: TimelineBackgroundProps) {
  const weekend = useMemo(
    () => Array.from({ length: window.days }, (_, index) => index).filter((i) => isWeekend(addDays(window.start, i))),
    [window],
  );
  if (dayWidth === 0) return null;
  const todayIndex = todayIndexIn(window, now);

  return (
    <div aria-hidden className="pointer-events-none absolute inset-0">
      {weekend.map((index) => (
        <div
          key={index}
          className="bg-muted/40 absolute inset-y-0"
          style={{ insetInlineStart: index * dayWidth, width: dayWidth }}
        />
      ))}
      {todayIndex !== undefined && (
        <div
          data-testid={header ? "task-timeline-today-line" : undefined}
          className="bg-primary absolute inset-y-0 w-px"
          style={{ insetInlineStart: (todayIndex + 0.5) * dayWidth }}
        />
      )}
    </div>
  );
}

/** A day as the header writes it: "7 Dec". The caller is a leaf, because the date formatter may suspend. */
export function useShortDay(): (date: Date) => string {
  const { locale } = useDateFormatter();
  return useMemo(() => {
    const formatter = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short" });
    return (date) => formatter.format(date);
  }, [locale]);
}

/** The drawn width of each text, measured beside the labels before the browser paints. Zero until it is known. */
function useTextWidths(texts: string[]): {
  hostRef: RefObject<HTMLSpanElement | null>;
  widthOf: (text: string) => number;
} {
  const hostRef = useRef<HTMLSpanElement>(null);
  const [widths, setWidths] = useState<ReadonlyMap<string, number>>(new Map());

  useLayoutEffect(() => {
    const host = hostRef.current;
    const unknown = texts.filter((text) => !widths.has(text));
    if (!host || unknown.length === 0) return;
    const measured = new Map(widths);
    for (const text of unknown) {
      host.textContent = text;
      measured.set(text, host.offsetWidth);
    }
    host.textContent = "";
    setWidths(measured);
  }, [texts, widths]);

  return { hostRef, widthOf: (text) => widths.get(text) ?? 0 };
}

type TimelineLabelsProps = { window: TimelineWindow; zoom: TimelineZoom; dayWidth: number; now: Date };

/** The month names, the tick labels and today's pill: a leaf, because the date formatter may suspend. */
function TimelineLabels({ window, zoom, dayWidth, now }: TimelineLabelsProps) {
  const { locale } = useDateFormatter();
  const shortDay = useShortDay();
  const today = shortDay(now);
  const { months, ticks, texts } = useMemo(() => {
    const monthName = new Intl.DateTimeFormat(locale, { month: "long", year: "numeric" });
    const months = windowMonths(window).map(({ index, date }) => ({ index, text: monthName.format(date) }));
    const ticks = windowTicks(window, zoom).map(({ index, date }) => ({ index, text: shortDay(date) }));
    return { months, ticks, texts: [...new Set([today, ...[...months, ...ticks].map(({ text }) => text)])] };
  }, [locale, shortDay, window, zoom, today]);
  const { hostRef, widthOf } = useTextWidths(texts);

  const todayIndex = todayIndexIn(window, now);
  const pillWidth = widthOf(today) + PILL_PADDING;
  // On the last days the pill stops at the grid's edge, so it never makes the grid scroll.
  const pillLeft =
    todayIndex === undefined ? undefined : Math.min(todayIndex * dayWidth, window.days * dayWidth - pillWidth);
  // The first month can be a few days long: it is not named when its name would run into the next one.
  const shownMonths = months.filter(
    ({ index, text }, position) =>
      position > 0 || months.length === 1 || (months[1].index - index) * dayWidth >= widthOf(text) + MONTH_GAP,
  );
  const shownTicks = ticks.filter(({ index, text }) => {
    if (pillLeft === undefined) return true;
    const left = index * dayWidth;
    return index !== todayIndex && (left >= pillLeft + pillWidth || left + widthOf(text) <= pillLeft);
  });

  return (
    <>
      <span ref={hostRef} aria-hidden className="invisible absolute text-xs whitespace-nowrap" />
      {shownMonths.map(({ index, text }) => (
        <span
          key={index}
          className="text-muted-foreground absolute top-1 text-xs whitespace-nowrap"
          style={{ insetInlineStart: index * dayWidth }}
        >
          {text}
        </span>
      ))}
      {shownTicks.map(({ index, text }) => (
        <span
          key={index}
          className="text-muted-foreground absolute top-7 text-xs whitespace-nowrap"
          style={{ insetInlineStart: index * dayWidth }}
        >
          {text}
        </span>
      ))}
      {pillLeft !== undefined && (
        <span
          data-testid="task-timeline-today-pill"
          className="bg-primary text-primary-foreground absolute top-7 rounded-full px-2 text-xs whitespace-nowrap"
          style={{ insetInlineStart: pillLeft }}
        >
          {today}
        </span>
      )}
    </>
  );
}

type TaskTimelineHeaderProps = TimelineLabelsProps & {
  /** The dates' cell: its width gives the width of a day. */
  lanesRef: Ref<HTMLDivElement>;
  /** False when every task sits in one unnamed row. */
  hasLeftColumn: boolean;
  onCollapseAll: () => void;
  onExpandAll: () => void;
};

export function TaskTimelineHeader({
  window,
  zoom,
  dayWidth,
  now,
  lanesRef,
  hasLeftColumn,
  onCollapseAll,
  onExpandAll,
}: TaskTimelineHeaderProps) {
  const t = useTranslations();

  return (
    <div className="flex border-b">
      {hasLeftColumn && (
        <div className={`${LEFT_CELL} flex items-center justify-between`}>
          <MicroLabel as="span" className="min-w-0 truncate">
            {t("task.timeline.project")}
          </MicroLabel>
          <div className="flex shrink-0 items-center">
            <TimelineIconButton
              testId="task-timeline-collapse-all"
              label={t("task.timeline.collapse")}
              onClick={onCollapseAll}
            >
              <MinusIcon />
            </TimelineIconButton>
            <TimelineIconButton
              testId="task-timeline-expand-all"
              label={t("task.timeline.expand")}
              onClick={onExpandAll}
            >
              <PlusIcon />
            </TimelineIconButton>
          </div>
        </div>
      )}
      <div ref={lanesRef} className={`${LANES_CELL} min-h-12 overflow-hidden`}>
        <TimelineBackground window={window} dayWidth={dayWidth} now={now} header />
        {dayWidth > 0 && (
          <Suspense fallback={null}>
            <TimelineLabels window={window} zoom={zoom} dayWidth={dayWidth} now={now} />
          </Suspense>
        )}
      </div>
    </div>
  );
}
