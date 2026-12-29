"use client";

import { type PointerEvent as ReactPointerEvent, useCallback, useEffect, useRef, useState } from "react";
import type { TaskInterface } from "../data/TaskInterface";
import type { TaskSpan } from "../timeline/taskSpan";
import { clampDragDays, DragMode } from "../timeline/timelineDrag";
import type { TimelineWindow } from "../timeline/timelineWindow";

/** Pointer movement under this many pixels is a click. */
const DRAG_THRESHOLD = 4;

export type TimelineDragState = { taskId: string; mode: DragMode; days: number } | undefined;

type TimelineDragParams = {
  dayWidth: number;
  window: TimelineWindow;
  onDrop: (task: TaskInterface, mode: DragMode, days: number) => void;
  /** Called with true when a bar is pressed, before any movement, and false when the press ends, after `onDrop`: the
   *  dates being dragged are those of the press, so no answer may replace them in between. */
  onPressChange?: (active: boolean) => void;
};

/** Moves a bar, or one of its edges, by whole days with a mouse or a pen. Touch never drags. */
export function useTimelineDrag(params: TimelineDragParams): {
  drag: TimelineDragState;
  /** Spread on the bar body or a handle. */
  handlers: (
    task: TaskInterface,
    span: TaskSpan,
    mode: DragMode,
  ) => { onPointerDown: (event: ReactPointerEvent) => void };
  /** True for the click that ends a drag, so that click does not open the editor, also after an Escape. Reading
   *  it resets it, and so does the end of that pointerup: a drag whose click never comes hides no later one. */
  wasDragged: () => boolean;
} {
  const [drag, setDrag] = useState<TimelineDragState>(undefined);
  const paramsRef = useRef(params);
  paramsRef.current = params;
  const draggedRef = useRef(false);
  /** Ends the running press or drag without a drop. */
  const cancelRef = useRef<(() => void) | undefined>(undefined);

  /** A pen press is running on a bar. */
  const penRef = useRef(false);

  useEffect(() => () => cancelRef.current?.(), []);

  // A browser pans the page with a pen as with a finger, and then cancels the drag. `touch-action` cannot tell the two
  // apart, and a finger that starts on a bar must still scroll, so only a pen's own movement is held back.
  useEffect(() => {
    const holdPage = (event: TouchEvent) => {
      if (penRef.current && event.cancelable) event.preventDefault();
    };
    document.addEventListener("touchmove", holdPage, { passive: false });
    return () => document.removeEventListener("touchmove", holdPage);
  }, []);

  const start = useCallback((event: ReactPointerEvent, task: TaskInterface, span: TaskSpan, mode: DragMode) => {
    draggedRef.current = false;
    // Ctrl and a click is the context menu on a Mac, which keeps the release for itself.
    if (event.pointerType === "touch" || event.button !== 0 || event.ctrlKey) return;
    // A handle sits inside the bar: only the handle's own drag starts.
    event.stopPropagation();
    cancelRef.current?.();

    const { pointerId, clientX: startX, clientY: startY, currentTarget: pressed } = event;
    penRef.current = event.pointerType === "pen";
    const direction = document.dir === "rtl" ? -1 : 1;
    let started = false;
    let days = 0;

    const end = (drop: boolean) => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      window.removeEventListener("keydown", onKeyDown);
      cancelRef.current = undefined;
      penRef.current = false;
      if (started) {
        if (drop && days !== 0) paramsRef.current.onDrop(task, mode, days);
        setDrag(undefined);
      }
      paramsRef.current.onPressChange?.(false);
    };

    const onMove = (moved: PointerEvent) => {
      if (moved.pointerId !== pointerId) return;
      // The release was lost, to a menu or another window: nothing is held any more, so nothing is dropped.
      if (moved.buttons === 0) {
        end(false);
        return;
      }
      const dx = moved.clientX - startX;
      if (!started) {
        if (Math.hypot(dx, moved.clientY - startY) < DRAG_THRESHOLD) return;
        started = true;
        // Not on pointerdown: a captured pointer sends a plain click to the bar and not to its checkbox.
        pressed.setPointerCapture(pointerId);
      }
      const { dayWidth, window: shown } = paramsRef.current;
      days = clampDragDays({ task, span, mode, days: Math.round((dx * direction) / dayWidth), window: shown });
      setDrag((current) =>
        current?.taskId === task.id && current.mode === mode && current.days === days
          ? current
          : { taskId: task.id, mode, days },
      );
    };
    // The browser sends the click in the same turn as the pointerup.
    const forgetAfterClick = () => void setTimeout(() => (draggedRef.current = false));
    const onUp = (released: PointerEvent) => {
      if (released.pointerId !== pointerId) return;
      draggedRef.current = started;
      forgetAfterClick();
      end(true);
    };
    const onCancel = (cancelled: PointerEvent) => {
      if (cancelled.pointerId === pointerId) end(false);
    };
    const onKeyDown = (key: KeyboardEvent) => {
      if (key.key !== "Escape" || !started) return;
      draggedRef.current = true;
      window.addEventListener("pointerup", forgetAfterClick, { once: true });
      end(false);
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    window.addEventListener("keydown", onKeyDown);
    cancelRef.current = () => end(false);
    paramsRef.current.onPressChange?.(true);
  }, []);

  const handlers = useCallback(
    (task: TaskInterface, span: TaskSpan, mode: DragMode) => ({
      onPointerDown: (event: ReactPointerEvent) => start(event, task, span, mode),
    }),
    [start],
  );

  const wasDragged = useCallback(() => {
    const dragged = draggedRef.current;
    draggedRef.current = false;
    return dragged;
  }, []);

  return { drag, handlers, wasDragged };
}
