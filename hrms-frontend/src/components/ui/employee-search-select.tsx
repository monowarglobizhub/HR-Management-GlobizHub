"use client";

/**
 * v3.41.0 — EmployeeSearchSelect: a searchable employee picker.
 *
 * Every "pick an employee" dropdown in the app (department head, branch head,
 * branch HR head, shift supervisor, department members, template targets)
 * uses this component so users can TYPE A NAME instead of scrolling a long
 * select. Matches against name, employee code, email, designation and
 * department — case-insensitive, multi-term ("ra sh" matches "Rahul Sharma").
 */

import { useMemo, useRef, useState, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { Search, X, ChevronDown, UserRound, Loader2 } from "lucide-react";
import { employeesApi } from "@/lib/api";
import { cn } from "@/lib/utils";

export interface PickerEmployee {
  id: string;
  firstName?: string | null;
  lastName?: string | null;
  email?: string | null;
  designation?: { name?: string | null } | null;
  department?: { name?: string | null } | null;
  branch?: { name?: string | null } | null;
}

export function fullName(e?: PickerEmployee | null): string {
  if (!e) return "";
  return `${e.firstName ?? ""} ${e.lastName ?? ""}`.trim() || e.email || e.id;
}

/** Shared employees query for pickers — cached 5 minutes. */
export function useEmployeesForPicker(enabled = true) {
  return useQuery({
    queryKey: ["employees-picker"],
    queryFn: async () => {
      const rows = await employeesApi.getAll();
      return (Array.isArray(rows) ? rows : (rows as any)?.data ?? []) as PickerEmployee[];
    },
    enabled,
    staleTime: 5 * 60 * 1000,
  });
}

interface Props {
  /** All active employees to choose from (usually useEmployeesForPicker().data). */
  employees: PickerEmployee[];
  /** Selected employee id (null = none). */
  value: string | null | undefined;
  onChange: (id: string | null) => void;
  placeholder?: string;
  disabled?: boolean;
  /** Show a ✕ to clear the selection (default true). */
  allowClear?: boolean;
  /** Optional client-side pre-filter (e.g. only one branch's employees). */
  filter?: (e: PickerEmployee) => boolean;
  /** Extra "None / clear" option label when allowClear. */
  emptyLabel?: string;
}

export default function EmployeeSearchSelect({
  employees,
  value,
  onChange,
  placeholder = "Search employee by name…",
  disabled,
  allowClear = true,
  filter,
  emptyLabel,
}: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);

  const selected = useMemo(
    () => employees.find((e) => e.id === value) ?? null,
    [employees, value],
  );

  const filtered = useMemo(() => {
    const pool = filter ? employees.filter(filter) : employees;
    const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (terms.length === 0) return pool.slice(0, 50);
    return pool
      .filter((e) => {
        const hay = [
          fullName(e),
          e.email ?? "",
          e.designation?.name ?? "",
          e.department?.name ?? "",
          e.branch?.name ?? "",
        ]
          .join(" ")
          .toLowerCase();
        return terms.every((t) => hay.includes(t));
      })
      .slice(0, 50);
  }, [employees, filter, query]);

  // focus the search box when the dropdown opens
  useEffect(() => {
    if (open) setTimeout(() => inputRef.current?.focus(), 30);
  }, [open]);

  // close on outside click
  useEffect(() => {
    if (!open) return;
    const handler = (ev: MouseEvent) => {
      if (!boxRef.current?.contains(ev.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [open]);

  return (
    <div className="relative w-full" ref={boxRef}>
      {/* Trigger */}
      <button
        type="button"
        disabled={disabled}
        onClick={() => !disabled && setOpen((o) => !o)}
        className={cn(
          "w-full flex items-center justify-between gap-2 rounded-lg border border-border bg-background px-3 py-2 text-sm text-left",
          disabled && "opacity-60 cursor-not-allowed",
        )}
      >
        <span
          className={cn(
            "truncate flex items-center gap-2",
            !selected && "text-muted-foreground",
          )}
        >
          <UserRound className="size-3.5 shrink-0 text-muted-foreground" />
          {selected ? fullName(selected) : placeholder}
          {selected?.designation?.name && (
            <span className="text-[10px] text-muted-foreground truncate">
              · {selected.designation.name}
            </span>
          )}
        </span>
        <span className="flex items-center gap-1 shrink-0">
          {selected && allowClear && (
            <X
              className="size-3.5 text-muted-foreground hover:text-destructive"
              onClick={(ev) => {
                ev.stopPropagation();
                onChange(null);
              }}
            />
          )}
          <ChevronDown className="size-3.5 text-muted-foreground" />
        </span>
      </button>

      {/* Dropdown */}
      {open && (
        <div className="absolute z-50 mt-1 w-full rounded-lg border border-border bg-background shadow-lg overflow-hidden">
          <div className="relative p-2 border-b border-border">
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground" />
            <input
              ref={inputRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") setOpen(false);
                if (
                  e.key === "Enter" &&
                  filtered.length === 1
                ) {
                  onChange(filtered[0].id);
                  setOpen(false);
                }
              }}
              placeholder="Type a name…"
              className="w-full rounded-md border border-border bg-background pl-8 pr-2 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-primary"
            />
          </div>
          <div className="max-h-56 overflow-y-auto">
            {allowClear && emptyLabel && (
              <button
                type="button"
                onClick={() => {
                  onChange(null);
                  setOpen(false);
                }}
                className="w-full text-left px-3 py-2 text-sm text-muted-foreground hover:bg-muted"
              >
                {emptyLabel}
              </button>
            )}
            {filtered.length === 0 ? (
              <p className="px-3 py-4 text-xs text-muted-foreground text-center">
                No employees match “{query}”.
              </p>
            ) : (
              filtered.map((e) => (
                <button
                  key={e.id}
                  type="button"
                  onClick={() => {
                    onChange(e.id);
                    setOpen(false);
                    setQuery("");
                  }}
                  className={cn(
                    "w-full text-left px-3 py-2 text-sm hover:bg-muted flex items-center justify-between gap-2",
                    e.id === value && "bg-primary/10",
                  )}
                >
                  <span className="truncate font-medium">{fullName(e)}</span>
                  <span className="text-[10px] text-muted-foreground truncate max-w-[45%]">
                    {[e.designation?.name, e.department?.name, e.branch?.name]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/** Small wrapper for the loading state of the shared employees query. */
export function EmployeeSearchSelectAsync({
  value,
  onChange,
  ...rest
}: Omit<Props, "employees"> & { enabled?: boolean }) {
  const { data: employees, isLoading } = useEmployeesForPicker(rest.enabled ?? true);
  if (isLoading) {
    return (
      <div className="w-full flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm text-muted-foreground">
        <Loader2 className="size-3.5 animate-spin" /> Loading employees…
      </div>
    );
  }
  return (
    <EmployeeSearchSelect
      employees={employees ?? []}
      value={value}
      onChange={onChange}
      {...rest}
    />
  );
}
