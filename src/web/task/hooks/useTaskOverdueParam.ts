"use client";

import { useCallback, useEffect, useState } from "react";

const OVERDUE_PARAM = "overdue";

/**
 * The "Overdue" filter of a task list, kept in the page address as `overdue=true`
 * (absent when off).
 *
 * The address is read from `window.location` once on mount, so this hook is not a Next
 * search-params hook consumer and needs no `<Suspense>` boundary (same shape as the
 * package's `useListSortParam`). `ready` is false until that read has happened; the list
 * holds its first request until then, so an address with `overdue=true` costs one
 * filtered request, not an unfiltered one followed by a filtered one.
 *
 * `setOverdue` replaces only the query string of the current path with
 * `history.replaceState`, keeping every other search param and the hash.
 */
export function useTaskOverdueParam(): {
  overdue: boolean;
  ready: boolean;
  setOverdue: (value: boolean) => void;
} {
  const [overdue, setOverdueState] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setOverdueState(new URLSearchParams(window.location.search).get(OVERDUE_PARAM) === "true");
    setReady(true);
  }, []);

  const setOverdue = useCallback((value: boolean) => {
    const search = new URLSearchParams(window.location.search);
    if (value) search.set(OVERDUE_PARAM, "true");
    else search.delete(OVERDUE_PARAM);

    const next = search.toString();
    window.history.replaceState(
      null,
      "",
      `${window.location.pathname}${next ? `?${next}` : ""}${window.location.hash}`,
    );
    setOverdueState(value);
  }, []);

  return { overdue, ready, setOverdue };
}
