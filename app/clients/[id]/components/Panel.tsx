import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * A card on the client page: title, an optional line under it, an optional action on the right (a link or a small
 * control), then the content. Every section of the page uses it so they line up and read the same.
 */
export default function Panel({
  title,
  description,
  action,
  wideAction = false,
  children,
  className,
  bodyClassName,
}: {
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  /** For a control with inputs: on phones it goes on its own line under the title. */
  wideAction?: boolean;
  children?: ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <section className={cn("rounded-xl border border-border bg-card shadow-sm", className)}>
      <header
        className={cn(
          "flex justify-between gap-4 px-5 pt-4",
          wideAction ? "flex-col gap-y-3 sm:flex-row sm:items-start" : "items-start"
        )}
      >
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-foreground">{title}</h2>
          {description && <p className="mt-0.5 text-sm text-muted-foreground">{description}</p>}
        </div>
        {action && <div className={cn("flex items-center gap-2", wideAction ? "min-w-0 sm:shrink-0" : "shrink-0")}>{action}</div>}
      </header>
      <div className={cn("px-5 pb-5 pt-4", bodyClassName)}>{children}</div>
    </section>
  );
}

/** A label over a value, for the small facts inside panels. */
export function Stat({ label, value, hint }: { label: ReactNode; value: ReactNode; hint?: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className="mt-1 truncate text-lg font-semibold tabular-nums text-foreground">{value}</dd>
      {hint && <dd className="mt-0.5 truncate text-xs text-muted-foreground">{hint}</dd>}
    </div>
  );
}

/** The quiet dashed box a panel shows when there's nothing to show yet. */
export function EmptyState({ title, hint, icon }: { title: ReactNode; hint?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-border px-4 py-8 text-center">
      {icon && <div className="mb-1 text-muted-foreground">{icon}</div>}
      <p className="text-sm font-medium text-foreground">{title}</p>
      {hint && <p className="max-w-sm text-sm text-muted-foreground">{hint}</p>}
    </div>
  );
}

/** Small rounded label for a status. */
export function Badge({
  tone = "neutral",
  children,
}: {
  tone?: "neutral" | "success" | "warning" | "danger";
  children: ReactNode;
}) {
  const tones = {
    neutral: "bg-muted text-muted-foreground",
    success: "bg-beshaped-green/10 text-beshaped-dark-green dark:text-beshaped-green",
    warning: "bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300",
    danger: "bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300",
  };
  return (
    <span className={cn("inline-flex items-center rounded-md px-1.5 py-0.5 text-xs font-medium", tones[tone])}>
      {children}
    </span>
  );
}
