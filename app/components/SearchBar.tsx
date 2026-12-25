"use client";

import { Search } from "lucide-react";
import { cn } from "@/lib/utils";
import { useMessages } from "@/lib/i18n/LocaleProvider";

export type FilterOption<T extends string> = { value: T; label: string; count: number };

interface SearchBarProps<T extends string> {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  /** Quick filters shown as chips beside the search, each with how many items it matches. */
  filters?: FilterOption<T>[];
  filter?: T;
  onFilterChange?: (value: T) => void;
}

export default function SearchBar<T extends string>({
  value,
  onChange,
  placeholder,
  filters,
  filter,
  onFilterChange,
}: SearchBarProps<T>) {
  const copy = useMessages().dashboard;
  return (
    <div className="flex flex-col gap-3 2xl:flex-row 2xl:items-center">
      <div className="relative flex-1">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <input
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          aria-label={copy.searchLabel}
          className="h-10 w-full rounded-lg border border-border bg-card pl-9 pr-3 text-sm text-card-foreground placeholder:text-muted-foreground transition-all focus:border-transparent focus:outline-none focus:ring-2 focus:ring-ring"
        />
      </div>

      {filters && filters.length > 0 && <FilterChips filters={filters} filter={filter} onFilterChange={onFilterChange} />}
    </div>
  );
}

/** A row of filter chips, one of them chosen, each with how many items it matches. */
export function FilterChips<T extends string>({
  filters,
  filter,
  onFilterChange,
}: {
  filters: FilterOption<T>[];
  filter?: T;
  onFilterChange?: (value: T) => void;
}) {
  const copy = useMessages().dashboard;
  return (
    <div role="radiogroup" aria-label={copy.filterLabel} className="flex flex-wrap gap-1.5">
      {filters.map((option) => {
        const active = option.value === filter;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onFilterChange?.(option.value)}
            className={cn(
              "inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors",
              active
                ? "border-action bg-action text-white"
                : "border-border bg-card text-card-foreground hover:bg-accent"
            )}
          >
            {option.label}
            <span className={cn("tabular-nums", active ? "text-white/80" : "text-muted-foreground")}>
              {option.count}
            </span>
          </button>
        );
      })}
    </div>
  );
}
