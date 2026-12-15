import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * A card for one part of a long form (assessment, exercise): title and one line of help on the left, optionally
 * how much is filled in on the right, the fields below. `id` is the section's anchor, for "jump to" links.
 */
export default function FormSection({
  id,
  title,
  description,
  filled,
  total,
  progressLabel,
  children,
}: {
  id: string;
  title: string;
  description?: ReactNode;
  filled?: number;
  total?: number;
  /** The "3 of 5" wording, for translated pages; defaults to English. */
  progressLabel?: (filled: number, total: number) => string;
  children: ReactNode;
}) {
  const showProgress = filled !== undefined && total !== undefined;
  const complete = showProgress && filled === total;
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      className="scroll-mt-8 overflow-hidden rounded-xl border border-border bg-card shadow-sm"
    >
      <div className="flex items-start justify-between gap-4 border-b border-border px-6 py-4">
        <div className="min-w-0">
          <h2 id={`${id}-title`} className="text-lg font-semibold text-card-foreground">
            {title}
          </h2>
          {description && <p className="mt-0.5 text-sm text-muted-foreground">{description}</p>}
        </div>
        {showProgress && (
          <span
            className={cn(
              "mt-1 shrink-0 rounded-md px-2 py-0.5 text-xs font-medium tabular-nums",
              complete
                ? "bg-beshaped-green/15 text-beshaped-dark-green dark:text-beshaped-green"
                : "bg-muted text-muted-foreground"
            )}
          >
            {progressLabel ? progressLabel(filled, total) : `${filled} of ${total}`}
          </span>
        )}
      </div>
      <div className="p-6">{children}</div>
    </section>
  );
}
