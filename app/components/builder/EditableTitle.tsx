"use client";

import { cn } from "@/lib/utils";

/**
 * A page title that is also the name field: it reads as plain title text, and clicking it edits the name.
 * `error` shows a message under it.
 */
export default function EditableTitle({
  id,
  label,
  value,
  onChange,
  placeholder,
  error,
  inputRef,
  autoFocus = false,
  size = "page",
}: {
  id: string;
  /** For screen readers, e.g. "Workout name". */
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  error?: string | null;
  inputRef?: React.Ref<HTMLInputElement>;
  /** Focus it on load, for a new item that has no name yet. */
  autoFocus?: boolean;
  /** "page" for a page title, "dialog" for a dialog's title (smaller). */
  size?: "page" | "dialog";
}) {
  return (
    <div className="max-w-3xl">
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <div>
        <input
          ref={inputRef}
          id={id}
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          autoComplete="off"
          autoFocus={autoFocus}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `${id}-error` : undefined}
          className={cn(
            "w-full bg-transparent py-0.5 tracking-tight text-foreground focus:outline-none",
            // Page titles try the nutrition builder's style (36px regular); dialog titles stay 20px semibold.
            size === "page"
              ? "text-4xl font-normal placeholder:text-muted-foreground/70"
              : "text-xl font-semibold placeholder:text-muted-foreground/60",
            error && "placeholder:text-destructive/60"
          )}
        />
      </div>
      {error && (
        <p id={`${id}-error`} role="alert" className="mt-1 text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
