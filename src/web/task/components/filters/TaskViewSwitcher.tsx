"use client";

import { cn } from "@carlonicora/nextjs-jsonapi/core";
import { useTranslations } from "next-intl";

export type TaskViewMode = "list" | "matrix" | "assigned" | "created" | "timeline";

const MODE_LABELS: Record<TaskViewMode, string> = {
  list: "task.views.list",
  matrix: "task.views.matrix",
  assigned: "task.my_tasks",
  created: "task.my_created_tasks",
  timeline: "task.views.timeline",
};

type TaskViewSwitcherProps = {
  value: TaskViewMode;
  modes: TaskViewMode[];
  onChange: (mode: TaskViewMode) => void;
};

export function TaskViewSwitcher({ value, modes, onChange }: TaskViewSwitcherProps) {
  const t = useTranslations();

  return (
    <div className="bg-muted inline-flex items-center rounded-md p-0.5 max-md:flex-wrap">
      {modes.map((mode) => (
        <button
          key={mode}
          type="button"
          data-testid={`task-view-${mode}`}
          onClick={() => onChange(mode)}
          className={cn(
            "rounded-sm px-3 py-1 text-xs font-medium whitespace-nowrap transition-colors max-md:min-h-[44px]",
            value === mode ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
          )}
        >
          {t(MODE_LABELS[mode])}
        </button>
      ))}
    </div>
  );
}
