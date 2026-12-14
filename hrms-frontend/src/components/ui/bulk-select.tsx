"use client";

/**
 * Reusable bulk-selection primitives (mark-all + bulk actions on data tables).
 *
 * Used by the employees directory, leave approvals, attendance register and
 * designations pages. Raw <input type="checkbox"> styling matches the
 * employees page — no radix checkbox.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";

/**
 * Multi-row selection state for one table. `ids` is the list of VISIBLE
 * (filtered) row ids; selection is pruned automatically when rows leave the
 * visible set so bulk actions never hit hidden rows.
 */
export function useBulkSelection(ids: string[]) {
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const idSet = useMemo(() => new Set(ids), [ids]);

  // Drop ids that are no longer visible (filtered out, refetched away…).
  useEffect(() => {
    setSelected((prev) => {
      if (prev.size === 0) return prev;
      const next = new Set([...prev].filter((id) => idSet.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [idSet]);

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  // Not all visible ids selected → select ALL of them; otherwise clear.
  const toggleAll = () =>
    setSelected((prev) =>
      ids.length > 0 && prev.size === ids.length ? new Set() : new Set(ids)
    );

  const clear = () => setSelected(new Set());

  const isSelected = (id: string) => selected.has(id);
  const isAllSelected = ids.length > 0 && selected.size === ids.length;
  const count = selected.size;

  return { selected, toggle, toggleAll, clear, isSelected, isAllSelected, count };
}

/** Header "select all" checkbox with indeterminate (some selected) support. */
export function SelectAllCheckbox({
  checked,
  indeterminate,
  onChange,
  label,
}: {
  checked: boolean;
  indeterminate?: boolean;
  onChange: () => void;
  label?: string;
}) {
  const ref = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (ref.current) ref.current.indeterminate = Boolean(indeterminate);
  }, [indeterminate]);

  return (
    <input
      ref={ref}
      type="checkbox"
      className="h-4 w-4 accent-indigo-600 cursor-pointer"
      checked={checked}
      onChange={onChange}
      aria-label={label}
      title={label}
    />
  );
}

/**
 * Fixed bottom-center action bar shown while rows are selected. `children`
 * are the bulk action buttons; a Clear button resets the selection.
 */
export function BulkActionBar({
  count,
  onClear,
  children,
}: {
  count: number;
  onClear: () => void;
  children: ReactNode;
}) {
  if (count <= 0) return null;

  return (
    <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 rounded-xl border bg-slate-900 text-white shadow-lg px-4 py-3 flex items-center gap-3">
      <span className="text-sm font-semibold tabular-nums whitespace-nowrap">
        {count} selected
      </span>
      {children}
      <button
        onClick={onClear}
        className="text-xs font-medium text-slate-300 hover:text-white cursor-pointer whitespace-nowrap"
        title="Clear selection"
      >
        Clear
      </button>
    </div>
  );
}
