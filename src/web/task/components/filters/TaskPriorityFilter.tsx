"use client";

import { DataListRetriever } from "@carlonicora/nextjs-jsonapi/client";
import {
  Badge,
  Button,
  Checkbox,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@carlonicora/nextjs-jsonapi/components";
import { ListFilterIcon, XIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useCallback, useMemo, useState } from "react";
import { TaskPriority } from "../../../../shared/task.priority";
import type { TaskInterface } from "../../data/TaskInterface";

type TaskPriorityFilterProps = {
  data: DataListRetriever<TaskInterface>;
  iconOnly?: boolean;
  /** Comma-separated priorities: when given, the ticked boxes come from it and not from the component's own
   *  state. An empty string ticks none. */
  value?: string;
};

export function TaskPriorityFilter({ data, iconOnly, value }: TaskPriorityFilterProps) {
  const t = useTranslations();

  const [ownPriorities, setOwnPriorities] = useState<string[]>([]);
  const selectedPriorities = useMemo(
    () => (value !== undefined ? value.split(",").filter(Boolean) : ownPriorities),
    [value, ownPriorities],
  );

  const handlePriorityToggle = useCallback(
    (priority: TaskPriority) => {
      const next = selectedPriorities.includes(priority)
        ? selectedPriorities.filter((p) => p !== priority)
        : [...selectedPriorities, priority];
      setOwnPriorities(next);
      if (next.length > 0) {
        data.addAdditionalParameter("filterPriority", next.join(","));
      } else {
        data.removeAdditionalParameter("filterPriority");
      }
    },
    [data, selectedPriorities],
  );

  const handleClearPriorities = useCallback(() => {
    setOwnPriorities([]);
    data.removeAdditionalParameter("filterPriority");
  }, [data]);

  return (
    <Popover>
      <PopoverTrigger
        data-testid="task-filter-priority"
        render={
          iconOnly ? (
            <Button
              size="icon-sm"
              variant="ghost"
              className="text-muted-foreground w-auto min-w-6 px-1 max-md:min-h-[44px] max-md:min-w-[44px]"
              aria-label={t("task.filter.priority")}
            />
          ) : (
            <Button size="sm" variant="ghost" className="text-muted-foreground gap-x-1" />
          )
        }
      >
        <ListFilterIcon className="h-3.5 w-3.5" />
        {!iconOnly && t("task.filter.priority")}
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
  );
}
