"use client";

import {
  Button,
  ContentTableSearch,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@carlonicora/nextjs-jsonapi/components";
import { useDateFormatter } from "@carlonicora/nextjs-jsonapi/contexts";
import { cn } from "@carlonicora/nextjs-jsonapi/core";
import { ChevronLeftIcon, ChevronRightIcon, EyeIcon, EyeOffIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { ReactNode, Suspense } from "react";
import type { TimelineTasks } from "../../hooks/useTimelineTasks";
import { startOfLocalDay, TimelineWindow, TimelineZoom, windowLastDay } from "../../timeline/timelineWindow";
import { TaskPriorityFilter } from "../filters/TaskPriorityFilter";
import { TaskCreateButton } from "../forms/TaskCreateButton";

const ZOOMS: { zoom: TimelineZoom; text: string }[] = [
  { zoom: "day", text: "1" },
  { zoom: "week", text: "7" },
  { zoom: "month", text: "30" },
];

type TimelineIconButtonProps = {
  /** Names the button and is its tooltip. */
  label: string;
  testId: string;
  onClick: () => void;
  pressed?: boolean;
  className?: string;
  children: ReactNode;
};

export function TimelineIconButton({ label, testId, onClick, pressed, className, children }: TimelineIconButtonProps) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            data-testid={testId}
            variant="ghost"
            size="icon-sm"
            aria-label={label}
            aria-pressed={pressed}
            className={cn("max-md:min-h-[44px] max-md:min-w-[44px]", className)}
            onClick={onClick}
          />
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

/** The first and last day on screen: a leaf, because the date formatter may suspend. */
function TimelineRange({ window }: { window: TimelineWindow }) {
  const { format } = useDateFormatter();

  return (
    <span data-testid="task-timeline-range" className="text-sm whitespace-nowrap">
      {`${format(window.start, "dateMedium")} – ${format(windowLastDay(window), "dateMedium")}`}
    </span>
  );
}

type TaskTimelineToolbarProps = {
  timeline: TimelineTasks;
  headerControl?: ReactNode;
};

export function TaskTimelineToolbar({ timeline, headerControl }: TaskTimelineToolbarProps) {
  const t = useTranslations();

  return (
    <div className="flex w-full flex-wrap items-center justify-between gap-x-2 gap-y-2 rounded-t-lg border-b p-4">
      <div className="flex flex-wrap items-center gap-2">
        <TimelineIconButton
          testId="task-timeline-prev"
          label={t("task.timeline.previous")}
          onClick={() => timeline.move(-1)}
        >
          <ChevronLeftIcon />
        </TimelineIconButton>
        <Button data-testid="task-timeline-today" variant="ghost" size="sm" onClick={() => timeline.goToday()}>
          {t("task.timeline.today")}
        </Button>
        <TimelineIconButton
          testId="task-timeline-next"
          label={t("task.timeline.next")}
          onClick={() => timeline.move(1)}
        >
          <ChevronRightIcon />
        </TimelineIconButton>
        <Suspense fallback={null}>
          <TimelineRange window={timeline.window} />
        </Suspense>
      </div>
      <div className="flex items-center gap-1">
        {ZOOMS.map(({ zoom, text }) => (
          <TimelineIconButton
            key={zoom}
            testId={`task-timeline-zoom-${zoom}`}
            label={t(`task.timeline.zoom.${zoom}`)}
            pressed={timeline.zoom === zoom}
            className={timeline.zoom === zoom ? "bg-accent" : undefined}
            onClick={() => timeline.setZoom(zoom)}
          >
            {text}
          </TimelineIconButton>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <TimelineIconButton
          testId="task-timeline-hide-done"
          label={t("task.timeline.hide_done")}
          pressed={timeline.hideDone}
          onClick={() => timeline.setHideDone(!timeline.hideDone)}
        >
          {timeline.hideDone ? <EyeOffIcon /> : <EyeIcon />}
        </TimelineIconButton>
        <Tooltip>
          <TooltipTrigger render={<span className="inline-flex" />}>
            <ContentTableSearch data={timeline.retriever} term={timeline.search} />
          </TooltipTrigger>
          <TooltipContent>{t("ui.search.button")}</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger render={<span className="inline-flex" />}>
            <TaskPriorityFilter data={timeline.retriever} iconOnly value={timeline.filterPriority ?? ""} />
          </TooltipTrigger>
          <TooltipContent>{t("task.filter.priority")}</TooltipContent>
        </Tooltip>
        {headerControl}
        <TaskCreateButton defaults={() => ({ dueDate: startOfLocalDay(new Date()) })} />
      </div>
    </div>
  );
}
