"use client";

import { CalendarDays } from "lucide-react";
import { cn } from "@/lib/utils";
import { daysAgo, localDateString } from "../lib/dates";
import { useMessages } from "@/lib/i18n/LocaleProvider";

/**
 * The day the assessment was done. Defaults to today; Today / Yesterday set the usual cases in one click, and the
 * date can't be in the future or left empty.
 */
export default function AssessmentDateField({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  const copy = useMessages().assessment;
  const today = localDateString(new Date());
  const yesterday = localDateString(daysAgo(1));
  const shortcuts = [
    { label: copy.today, value: today },
    { label: copy.yesterday, value: yesterday },
  ];

  return (
    <div className="min-w-0">
      <div className="mb-1.5 flex items-baseline justify-between gap-2">
        <label htmlFor="assessment-date" className="text-xs font-medium text-muted-foreground">
          {copy.assessmentDate}
        </label>
        <div className="flex gap-2">
          {shortcuts.map((s) => (
            <button
              key={s.label}
              type="button"
              onClick={() => onChange(s.value)}
              aria-pressed={value === s.value}
              className={cn(
                "rounded text-xs transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                value === s.value
                  ? "font-medium text-beshaped-dark-green dark:text-beshaped-green"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>
      <div className="relative">
        <CalendarDays className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <input
          id="assessment-date"
          type="date"
          required
          value={value}
          max={today}
          onChange={(e) => {
            const next = e.target.value;
            // Typed dates can get past `max`; an assessment can't be done in the future.
            onChange(next && next > today ? today : next);
          }}
          onBlur={() => {
            if (!value) onChange(today);
          }}
          className="h-10 w-full rounded-lg border border-border bg-card pl-9 pr-3 text-sm tabular-nums text-card-foreground focus:outline-none focus:ring-2 focus:ring-ring"
        />
      </div>
    </div>
  );
}
