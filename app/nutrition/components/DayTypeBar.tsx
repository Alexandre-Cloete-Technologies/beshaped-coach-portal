"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Copy, FilePlus, Plus, Trash2 } from "lucide-react";
import { useMessages } from "@/lib/i18n/LocaleProvider";
import { cn } from "@/lib/utils";
import { ALL_WEEKDAYS, type PlanDay } from "../lib/foods";

/**
 * The plan's day types (training day, rest day…) as tabs, each with the weekdays it covers. The selected one's
 * meals and targets show below; here it can be renamed, given weekdays, copied into a new day type or deleted.
 */
export default function DayTypeBar({
  days,
  activeId,
  onSelect,
  onRename,
  onWeekdays,
  onAdd,
  onDelete,
  children,
}: {
  days: PlanDay[];
  activeId: string;
  onSelect: (id: string) => void;
  onRename: (id: string, name: string) => void;
  /** Sets a day type's weekdays; the caller takes those weekdays off the other day types. */
  onWeekdays: (id: string, weekdays: number[]) => void;
  onAdd: (mode: "copy" | "empty") => void;
  onDelete: (id: string) => void;
  /** The selected day type's own settings shown under it, e.g. its daily targets. */
  children?: ReactNode;
}) {
  const copy = useMessages().nutritionExtra;
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const active = days.find((d) => d.id === activeId) ?? days[0];
  const label = (d: PlanDay) => d.name.trim() || copy.everyDay;

  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: PointerEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenuOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [menuOpen]);

  const weekdaySummary = (d: PlanDay) => {
    if (d.weekdays.length === 7) return copy.everyDay;
    if (d.weekdays.length === 0) return copy.noWeekdays;
    return [...d.weekdays].sort().map((w) => copy.weekdaysShort[w]).join(", ");
  };

  const assigned = new Set(days.flatMap((d) => d.weekdays));
  const unassigned = ALL_WEEKDAYS.filter((w) => !assigned.has(w));

  const toggleWeekday = (w: number) => {
    const has = active.weekdays.includes(w);
    onWeekdays(active.id, has ? active.weekdays.filter((x) => x !== w) : [...active.weekdays, w]);
  };

  return (
    <section aria-label={copy.dayTypes} className="rounded-xl border border-border bg-card shadow-sm">
      <div className="flex flex-col items-start justify-between gap-3 border-b border-border px-5 py-3.5 sm:flex-row">
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-card-foreground">{copy.dayTypes}</h2>
          <p className="mt-0.5 text-sm text-muted-foreground">{copy.dayTypesHint}</p>
        </div>
        <div ref={menuRef} className="relative shrink-0">
          <button
            type="button"
            onClick={() => setMenuOpen((o) => !o)}
            aria-expanded={menuOpen}
            aria-haspopup="menu"
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-sm font-medium text-card-foreground shadow-sm transition-colors hover:bg-muted"
          >
            <Plus className="h-4 w-4" />
            {copy.addDayType}
          </button>
          {menuOpen && (
            <div role="menu" className="absolute left-0 z-20 mt-1.5 w-56 sm:left-auto sm:right-0 overflow-hidden rounded-xl border border-border bg-popover p-1 shadow-lg">
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  onAdd("copy");
                }}
                className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-popover-foreground hover:bg-muted"
              >
                <Copy className="h-4 w-4 text-muted-foreground" />
                {copy.copyOfDay(label(active))}
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  onAdd("empty");
                }}
                className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-popover-foreground hover:bg-muted"
              >
                <FilePlus className="h-4 w-4 text-muted-foreground" />
                {copy.emptyDay}
              </button>
            </div>
          )}
        </div>
      </div>

      {/* One tab per day type. */}
      <div role="tablist" aria-label={copy.dayTypes} className="flex gap-2 overflow-x-auto px-5 pt-4">
        {days.map((d) => {
          const selected = d.id === active.id;
          return (
            <button
              key={d.id}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => onSelect(d.id)}
              className={cn(
                "min-w-[9rem] shrink-0 rounded-lg border px-3 py-2 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                selected ? "border-action bg-action/5" : "border-border bg-card hover:bg-muted"
              )}
            >
              <span className={cn("block truncate text-sm", selected ? "font-semibold text-card-foreground" : "font-medium text-card-foreground")}>
                {label(d)}
              </span>
              <span className="block truncate text-xs text-muted-foreground">
                {weekdaySummary(d)} · {copy.mealCount(d.meals.length)}
              </span>
            </button>
          );
        })}
      </div>

      {/* The selected day type's name and weekdays. */}
      <div className="flex flex-wrap items-end gap-x-6 gap-y-3 px-5 py-4">
        {/* Same control as the program builder's Free / Custom / Paid. */}
        <div className="w-full sm:w-72">
          <p className="mb-1.5 block text-xs font-medium text-muted-foreground">{copy.dayName}</p>
          <div
            role="radiogroup"
            aria-label={copy.dayName}
            className="flex overflow-hidden rounded-lg border border-border divide-x divide-border"
          >
            {copy.dayPresets.map((preset) => {
              const selected = active.name.trim().toLowerCase() === preset.toLowerCase();
              return (
                <button
                  key={preset}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => onRename(active.id, preset)}
                  className={cn(
                    "flex-1 px-3 py-1.5 text-sm transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                    selected ? "bg-action text-white" : "bg-card text-card-foreground hover:bg-muted"
                  )}
                >
                  {preset}
                </button>
              );
            })}
          </div>
        </div>
        <div className="w-full sm:w-auto">
          <span className="mb-1.5 block text-xs font-medium text-muted-foreground">{copy.appliesOn}</span>
          <div className="flex gap-1" role="group" aria-label={copy.appliesOn}>
            {ALL_WEEKDAYS.map((w) => {
              const on = active.weekdays.includes(w);
              return (
                <button
                  key={w}
                  type="button"
                  aria-pressed={on}
                  onClick={() => toggleWeekday(w)}
                  className={cn(
                    "h-9 min-w-0 flex-1 rounded-md sm:w-11 sm:flex-none border text-xs font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    on ? "border-action bg-action text-white" : "border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground"
                  )}
                >
                  {copy.weekdaysShort[w]}
                </button>
              );
            })}
          </div>
        </div>
        {days.length > 1 && (
          <button
            type="button"
            onClick={() => onDelete(active.id)}
            className="ml-auto inline-flex h-9 items-center gap-1.5 rounded-md px-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
          >
            <Trash2 className="h-4 w-4" />
            {copy.deleteDayType(label(active))}
          </button>
        )}
        {unassigned.length > 0 && days.length > 1 && (
          <p className="w-full text-xs text-amber-700">
            {copy.notAssigned(unassigned.map((w) => copy.weekdaysShort[w]).join(", "))}
          </p>
        )}
      </div>

      {children && <div className="border-t border-border px-5 pb-4">{children}</div>}
    </section>
  );
}
