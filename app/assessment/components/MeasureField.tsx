"use client";

import { useId } from "react";
import { cn } from "@/lib/utils";
import { sanitizeDecimal } from "../lib/fields";

/**
 * One numeric measurement: label, a text box that only takes a decimal number, and the unit inside the box.
 * Pass `hideLabel` where the label is already visible elsewhere (the left/right limb table); it stays for screen
 * readers.
 */
export default function MeasureField({
  label,
  unit,
  value,
  onChange,
  placeholder,
  hideLabel = false,
  className,
}: {
  label: string;
  unit: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  hideLabel?: boolean;
  className?: string;
}) {
  const id = useId();
  return (
    <div className={cn("min-w-0", className)}>
      <label
        htmlFor={id}
        className={cn("mb-1.5 block text-xs font-medium text-muted-foreground", hideLabel && "sr-only")}
      >
        {label}
      </label>
      <div className="relative">
        <input
          id={id}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          value={value}
          placeholder={placeholder ?? "0"}
          onChange={(e) => onChange(sanitizeDecimal(e.target.value))}
          className="h-10 w-full rounded-lg border border-border bg-card pl-3 pr-11 text-sm tabular-nums text-card-foreground placeholder:text-muted-foreground/60 focus:outline-none focus:ring-2 focus:ring-ring"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs text-muted-foreground"
        >
          {unit}
        </span>
      </div>
    </div>
  );
}
