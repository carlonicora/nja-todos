"use client";

import { Tooltip, TooltipContent, TooltipTrigger } from "@carlonicora/nextjs-jsonapi/components";
import { useTranslations } from "next-intl";
import type { EisenhowerQuadrant } from "../utils/getEisenhowerQuadrant";

type EisenhowerIconProps = {
  /** The caller computes it with `getEisenhowerQuadrant(priority, dueDate, now)`, reading the clock once per render. */
  quadrant: EisenhowerQuadrant;
  className?: string;
};

// The same color tokens as the board's quadrant titles (EisenhowerMatrixBoard QUADRANTS).
const QUADRANT_CONFIG: Record<EisenhowerQuadrant, { index: number; fillClass: string }> = {
  do: { index: 0, fillClass: "fill-destructive" },
  defer: { index: 1, fillClass: "fill-warning" },
  delegate: { index: 2, fillClass: "fill-primary" },
  delete: { index: 3, fillClass: "fill-muted-foreground" },
};

const QUADRANT_POSITIONS = [
  { x: 1, y: 1 }, // top-left: do
  { x: 13, y: 1 }, // top-right: defer
  { x: 1, y: 13 }, // bottom-left: delegate
  { x: 13, y: 13 }, // bottom-right: delete
];

export function EisenhowerIcon({ quadrant, className }: EisenhowerIconProps) {
  const t = useTranslations();
  const config = QUADRANT_CONFIG[quadrant];
  const label = t(`task.eisenhower.${quadrant}`);

  return (
    <Tooltip>
      <TooltipTrigger>
        <svg
          viewBox="0 0 24 24"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className={className}
          role="img"
          aria-label={label}
        >
          {QUADRANT_POSITIONS.map((pos, i) => (
            <rect
              key={i}
              x={pos.x}
              y={pos.y}
              width={10}
              height={10}
              rx={2}
              className={i === config.index ? config.fillClass : "fill-transparent stroke-border"}
              strokeWidth={i === config.index ? 0 : 0.5}
            />
          ))}
        </svg>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}
