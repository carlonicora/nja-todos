"use client";

import { DataListRetriever } from "@carlonicora/nextjs-jsonapi/client";
import {
  Badge,
  Button,
  Checkbox,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Switch,
} from "@carlonicora/nextjs-jsonapi/components";
import { ListFilterIcon, XIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useCallback, useState } from "react";
import { TaskPriority } from "../../../../shared/task.priority";

// The label fills the row's height on phones, so its whole area toggles the switch.
const SWITCH_ROW =
  "flex items-center gap-x-1.5 max-md:min-h-[44px] max-md:[&>label]:flex max-md:[&>label]:min-h-[44px] max-md:[&>label]:items-center";

// The touch area starts inside the 1 px border and shrinks with the switch: (14.6 + 2 × 23) × 0.75 = 45 px.
const SWITCH = "scale-75 max-md:after:-inset-y-[23px]";

type TaskListFiltersProps = {
  data: DataListRetriever<any>;
  overdue: boolean;
  onOverdueChange: (value: boolean) => void;
};

export function TaskListFilters({ data, overdue, onOverdueChange }: TaskListFiltersProps) {
  const t = useTranslations();

  const [showCompleted, setShowCompleted] = useState(false);
  const [selectedPriorities, setSelectedPriorities] = useState<TaskPriority[]>([]);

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

  const handlePriorityToggle = useCallback(
    (priority: TaskPriority) => {
      const next = selectedPriorities.includes(priority)
        ? selectedPriorities.filter((p) => p !== priority)
        : [...selectedPriorities, priority];
      setSelectedPriorities(next);
      if (next.length > 0) {
        data.addAdditionalParameter("filterPriority", next.join(","));
      } else {
        data.removeAdditionalParameter("filterPriority");
      }
    },
    [data, selectedPriorities],
  );

  const handleClearPriorities = useCallback(() => {
    setSelectedPriorities([]);
    data.removeAdditionalParameter("filterPriority");
  }, [data]);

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
      <Popover>
        <PopoverTrigger
          data-testid="task-filter-priority"
          render={<Button size="sm" variant="ghost" className="text-muted-foreground gap-x-1" />}
        >
          <ListFilterIcon className="h-3.5 w-3.5" />
          {t("task.filter.priority")}
          {selectedPriorities.length > 0 && (
            <Badge data-testid="task-filter-priority-count" className="ms-0.5 tabular-nums">
              {selectedPriorities.length}
            </Badge>
          )}
        </PopoverTrigger>
        <PopoverContent align="start" className="w-48 p-0">
          <div className="p-2">
            {Object.values(TaskPriority).map((priority) => (
              <label
                key={priority}
                className="hover:bg-muted flex cursor-pointer items-center gap-x-2 rounded-md px-2 py-1.5"
              >
                <Checkbox
                  checked={selectedPriorities.includes(priority)}
                  onCheckedChange={() => handlePriorityToggle(priority)}
                />
                <span className="text-xs">{t("task.priorities", { priority })}</span>
              </label>
            ))}
          </div>
          {selectedPriorities.length > 0 && (
            <div className="border-t px-2 py-1.5">
              <Button size="sm" variant="ghost" className="h-7 w-full text-xs" onClick={handleClearPriorities}>
                <XIcon className="me-1 h-3 w-3" />
                {t("task.filter.clear")}
              </Button>
            </div>
          )}
        </PopoverContent>
      </Popover>
    </div>
  );
}
