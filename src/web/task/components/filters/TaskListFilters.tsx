"use client";

import { DataListRetriever } from "@carlonicora/nextjs-jsonapi/client";
import { Switch } from "@carlonicora/nextjs-jsonapi/components";
import { useTranslations } from "next-intl";
import { useCallback, useState } from "react";
import type { TaskInterface } from "../../data/TaskInterface";
import { TaskPriorityFilter } from "./TaskPriorityFilter";

// The label fills the row's height on phones, so its whole area toggles the switch.
const SWITCH_ROW =
  "flex items-center gap-x-1.5 max-md:min-h-[44px] max-md:[&>label]:flex max-md:[&>label]:min-h-[44px] max-md:[&>label]:items-center";

// The touch area starts inside the 1 px border and shrinks with the switch: (14.6 + 2 × 23) × 0.75 = 45 px.
const SWITCH = "scale-75 max-md:after:-inset-y-[23px]";

type TaskListFiltersProps = {
  data: DataListRetriever<TaskInterface>;
  overdue: boolean;
  onOverdueChange: (value: boolean) => void;
};

export function TaskListFilters({ data, overdue, onOverdueChange }: TaskListFiltersProps) {
  const t = useTranslations();

  const [showCompleted, setShowCompleted] = useState(false);

  const handleCompletedToggle = useCallback(
    (checked: boolean) => {
      setShowCompleted(checked);
      if (checked) {
        // One parameter carries both switches: "Completed" replaces "Overdue" in the same request.
        if (overdue) onOverdueChange(false);
        data.addAdditionalParameter("completedFilter", "completed");
      } else {
        data.removeAdditionalParameter("completedFilter");
      }
    },
    [data, overdue, onOverdueChange],
  );

  const handleOverdueToggle = useCallback(
    (checked: boolean) => {
      if (checked) {
        setShowCompleted(false);
        onOverdueChange(true);
        data.addAdditionalParameter("completedFilter", "overdue");
      } else {
        onOverdueChange(false);
        data.removeAdditionalParameter("completedFilter");
      }
    },
    [data, onOverdueChange],
  );

  return (
    <div className="flex items-center gap-x-2 max-md:flex-wrap max-md:gap-y-2">
      <div className={SWITCH_ROW}>
        <Switch
          id="completed-filter"
          data-testid="task-filter-completed"
          checked={showCompleted}
          onCheckedChange={handleCompletedToggle}
          className={SWITCH}
        />
        {/* A filter toggle, not a form field: role 8 (UI chrome) on a plain label, so the text still toggles the switch. */}
        <label htmlFor="completed-filter" className="text-muted-foreground cursor-pointer text-xs">
          {t("task.filter.completed")}
        </label>
      </div>
      <div className={SWITCH_ROW}>
        <Switch
          id="overdue-filter"
          data-testid="task-filter-overdue"
          checked={overdue}
          onCheckedChange={handleOverdueToggle}
          className={SWITCH}
        />
        {/* A filter toggle, not a form field: role 8 (UI chrome) on a plain label, so the text still toggles the switch. */}
        <label htmlFor="overdue-filter" className="text-muted-foreground cursor-pointer text-xs">
          {t("task.filter.overdue")}
        </label>
      </div>
      <TaskPriorityFilter data={data} />
    </div>
  );
}
