"use client";

import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import BuilderLayout from "../../components/builder/BuilderLayout";
import type { BreadcrumbItem } from "../../components/Breadcrumbs";
import { useMessages } from "@/lib/i18n/LocaleProvider";

/**
 * Grey placeholders shaped like the workout builder's real content, shown while it loads, so the page keeps the
 * same frame from the first moment and nothing jumps when the data arrives.
 */

function Bone({ className, style }: { className?: string; style?: React.CSSProperties }) {
  return <div aria-hidden="true" style={style} className={cn("animate-pulse rounded-md bg-muted", className)} />;
}

/** The library list on the left, same header as the real one; grey rows below unless `rows` is false. */
export function LibraryRailSkeleton({ rows = true }: { rows?: boolean }) {
  const copy = useMessages().workouts;
  return (
    <>
      <div className="space-y-3 border-b border-border p-4">
        <div>
          <h2 className="text-sm font-semibold text-card-foreground">{copy.library}</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">{copy.libraryHint}</p>
        </div>
        {rows && (
          <>
            <Bone className="h-9 w-full rounded-lg" />
            <div className="flex flex-wrap gap-1">
              {[40, 56, 48, 72, 56, 48].map((w, i) => (
                <Bone key={i} className="h-6" style={{ width: w }} />
              ))}
            </div>
          </>
        )}
      </div>
      {rows && (
        <div className="p-2">
          <LibraryRowsSkeleton />
        </div>
      )}
    </>
  );
}

/** Just the rows of the library list (while it loads inside the real rail). */
export function LibraryRowsSkeleton() {
  const copy = useMessages().workouts;
  return (
    <div className="space-y-0.5" role="status" aria-label={copy.loadingExercises}>
      {Array.from({ length: 7 }, (_, i) => (
        <div key={i} className="flex items-center gap-2 px-2 py-2">
          <div className="min-w-0 flex-1 space-y-1.5">
            <Bone className={cn("h-3.5", i % 3 === 0 ? "w-3/4" : i % 3 === 1 ? "w-2/3" : "w-1/2")} />
            <Bone className="h-3 w-1/3" />
          </div>
          <Bone className="size-6 rounded-lg" />
        </div>
      ))}
    </div>
  );
}

/** Exercise cards in the middle, the same height as real ones. */
export function ExerciseRowsSkeleton({ count = 3 }: { count?: number }) {
  const copy = useMessages().workouts;
  return (
    <ol className="space-y-2" role="status" aria-label={copy.loadingExercises}>
      {Array.from({ length: count }, (_, i) => (
        <li key={i} className="rounded-xl border border-border bg-card shadow-sm">
          <div className="flex items-center gap-3 px-3 pt-3">
            <Bone className="h-8 w-6" />
            <Bone className="size-6" />
            <div className="min-w-0 flex-1 space-y-1.5">
              <Bone className={cn("h-3.5", i % 2 === 0 ? "w-48" : "w-36")} />
              <Bone className="h-3 w-24" />
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-x-8 gap-y-3 px-3 pb-3 pl-[4.75rem] pt-2.5">
            <Bone className="h-8 w-56" />
            <Bone className="h-8 w-80" />
          </div>
        </li>
      ))}
    </ol>
  );
}

function DetailsSkeleton() {
  const copy = useMessages().workouts;
  return (
    <div className="overflow-hidden rounded-xl border border-border bg-card shadow-sm">
      <div className="border-b border-border px-6 py-4">
        <h2 className="text-lg font-semibold text-card-foreground">{copy.details}</h2>
      </div>
      <div className="space-y-4 p-6">
        <Bone className="h-3 w-20" />
        <Bone className="h-24 w-full rounded-lg" />
        <Bone className="h-16 w-full rounded-lg" />
      </div>
    </div>
  );
}

/** The whole builder while the workout itself loads. */
export function WorkoutBuilderSkeleton() {
  const copy = useMessages().workouts;
  return (
    <BuilderLayout
      rail={<LibraryRailSkeleton />}
      breadcrumbs={[{ label: copy.title, href: "/workouts" }, { label: "…" }]}
      title={<Bone className="my-1.5 h-8 w-64" />}
      meta={<Bone className="mt-1 h-4 w-32" />}
      actions={
        <>
          <Bone className="h-10 w-20 rounded-lg" />
          <Bone className="h-10 w-32 rounded-lg" />
        </>
      }
      details={<DetailsSkeleton />}
    >
      <ExerciseRowsSkeleton />
    </BuilderLayout>
  );
}

/** "Not found" / "couldn't load" in the same frame as the builder. */
export function WorkoutBuilderMessage({
  breadcrumb,
  title,
  children,
  actions,
}: {
  breadcrumb: string;
  title: string;
  children: ReactNode;
  actions: ReactNode;
}) {
  const copy = useMessages().workouts;
  const breadcrumbs: BreadcrumbItem[] = [{ label: copy.title, href: "/workouts" }, { label: breadcrumb }];
  return (
    <BuilderLayout
      rail={<LibraryRailSkeleton rows={false} />}
      breadcrumbs={breadcrumbs}
      title={<h1 className="text-3xl font-semibold tracking-tight text-foreground">{title}</h1>}
      actions={actions}
    >
      <div role="alert" className="rounded-xl border border-border bg-card p-8 text-center shadow-sm">
        {children}
      </div>
    </BuilderLayout>
  );
}
