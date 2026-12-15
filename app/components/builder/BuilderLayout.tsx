import type { ReactNode } from "react";
import Navbar from "../Navbar";
import Breadcrumbs, { type BreadcrumbItem } from "../Breadcrumbs";

/**
 * The full-width layout for the builders (workouts, and programs once moved over): the top nav, a library rail
 * on the left at full height, and the page itself on the right: breadcrumbs, the editable title with one line of
 * summary, the actions (Cancel / Save) at top right, then the canvas and an optional details panel.
 */
export default function BuilderLayout({
  rail,
  breadcrumbs,
  title,
  meta,
  actions,
  details,
  children,
}: {
  /** The library on the left (search, filter, items to add). */
  rail: ReactNode;
  breadcrumbs: BreadcrumbItem[];
  /** Usually an <EditableTitle>. */
  title: ReactNode;
  /** One line under the title, e.g. "6 exercises · 22 sets". */
  meta?: ReactNode;
  actions: ReactNode;
  /** Settings beside the canvas on wide screens, below it on narrower ones. */
  details?: ReactNode;
  /** The thing being built. */
  children: ReactNode;
}) {
  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-background">
      <Navbar />

      <div className="flex flex-1 overflow-hidden">
        <aside className="flex w-[280px] shrink-0 flex-col border-r border-border bg-card">{rail}</aside>

        <main className="flex-1 overflow-y-auto">
          {/* At least the screen's height, so the canvas can stretch down to the bottom (e.g. a drop zone). */}
          <div className="mx-auto flex min-h-full w-full max-w-[1600px] flex-col p-6">
            <Breadcrumbs items={breadcrumbs} />
            <div className="mb-6 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
              <div className="min-w-0 flex-1">
                {title}
                {/* A div, not a <p>: meta can be a block (e.g. a loading placeholder). */}
                {meta && <div className="mt-1 text-sm text-muted-foreground">{meta}</div>}
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-3">{actions}</div>
            </div>

            {/* The canvas fills the height left; the details panel keeps its own height (beside it, or below). */}
            <div
              className={
                details
                  ? "grid flex-1 grid-rows-[1fr_auto] gap-6 xl:grid-cols-[minmax(0,1fr)_20rem] xl:grid-rows-1"
                  : "flex flex-1 flex-col"
              }
            >
              <div className="flex min-w-0 flex-1 flex-col">{children}</div>
              {details && <div className="xl:sticky xl:top-6 xl:self-start">{details}</div>}
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}
