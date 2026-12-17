"use client";

import { useMemo } from "react";
import { GripVertical, Plus, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useMessages } from "@/lib/i18n/LocaleProvider";
import { LibraryRowsSkeleton } from "./BuilderSkeletons";
import { muscleGroupOrder, type Exercise } from "../lib/exercise";
import type { WorkoutEditorState } from "../lib/useWorkoutEditor";

type RailProps = Pick<
  WorkoutEditorState,
  | "library"
  | "loadingLibrary"
  | "libraryError"
  | "reloadLibrary"
  | "filteredLibrary"
  | "searchQuery"
  | "setSearchQuery"
  | "selectedCategories"
  | "setSelectedCategories"
  | "addFromLibrary"
  | "saveBlocked"
  | "workoutExercises"
>;

/** The exercise library down the left of the builder: search, a muscle-group filter, and exercises to add. */
export default function ExerciseLibraryRail({
  library,
  loadingLibrary,
  libraryError,
  reloadLibrary,
  filteredLibrary,
  searchQuery,
  setSearchQuery,
  selectedCategories,
  setSelectedCategories,
  addFromLibrary,
  saveBlocked,
  workoutExercises,
}: RailProps) {
  const copy = useMessages().workouts;
  // How many times each exercise is already in the workout, shown on its row.
  const timesAdded = useMemo(() => {
    const counts = new Map<string, number>();
    for (const row of workoutExercises) counts.set(row.id, (counts.get(row.id) ?? 0) + 1);
    return counts;
  }, [workoutExercises]);

  return (
    <>
      <div className="space-y-3 border-b border-border p-4">
        <div>
          <h2 className="text-sm font-semibold text-card-foreground">{copy.library}</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">{copy.libraryHint}</p>
        </div>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <input
            type="search"
            aria-label={copy.searchExercises}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={copy.searchExercises}
            className="h-9 w-full rounded-lg border border-border bg-card pl-9 pr-3 text-sm text-card-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
          />
        </div>
        {/* Same chips as the Exercises page: "All" clears the filter, each group toggles, several can be on. */}
        <div className="flex flex-wrap gap-1" role="group" aria-label={copy.filterByGroup}>
          <FilterChip
            label={copy.all}
            active={selectedCategories.size === 0}
            onClick={() => setSelectedCategories(new Set())}
          />
          {muscleGroupOrder.map((g) => (
            <FilterChip
              key={g}
              label={copy.groups[g] ?? g}
              active={selectedCategories.has(g)}
              onClick={() =>
                setSelectedCategories((prev) => {
                  const next = new Set(prev);
                  if (next.has(g)) next.delete(g);
                  else next.add(g);
                  return next;
                })
              }
            />
          ))}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-2">
        {loadingLibrary ? (
          <LibraryRowsSkeleton />
        ) : libraryError ? (
          <div role="alert" className="p-4 text-center">
            <p className="text-sm font-medium text-card-foreground">{copy.libraryError}</p>
            <p className="mt-1 text-xs text-muted-foreground">
              {saveBlocked ? copy.libraryErrorBlocked : copy.loadFailedHint}
            </p>
            <Button variant="outline" size="sm" className="mt-3" onClick={reloadLibrary}>
              {copy.tryAgain}
            </Button>
          </div>
        ) : library.length === 0 ? (
          <p className="p-4 text-center text-sm text-muted-foreground">{copy.libraryEmpty}</p>
        ) : filteredLibrary.length === 0 ? (
          <p className="p-4 text-center text-sm text-muted-foreground">{copy.noExercisesMatch}</p>
        ) : (
          <ul className="space-y-0.5">
            {filteredLibrary.map((ex) => (
              <LibraryItem key={ex.id} exercise={ex} added={timesAdded.get(ex.id) ?? 0} onAdd={addFromLibrary} />
            ))}
          </ul>
        )}
      </div>
    </>
  );
}

function FilterChip({
  label,
  active,
  onClick,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        "rounded-md border px-2.5 py-1 text-xs font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        active
          ? "border-action bg-action text-white"
          : "border-border bg-muted/50 text-foreground hover:border-foreground/20 hover:bg-muted"
      )}
    >
      {label}
    </button>
  );
}

function LibraryItem({
  exercise,
  added,
  onAdd,
}: {
  exercise: Exercise;
  added: number;
  onAdd: (ex: Exercise) => void;
}) {
  const copy = useMessages().workouts;
  const equipment = useMessages().equipment;
  return (
    <li
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData("exercise", JSON.stringify(exercise));
        e.dataTransfer.effectAllowed = "copy";
      }}
      className="group flex cursor-grab items-center gap-2 rounded-lg px-2 py-2 transition-colors hover:bg-muted active:cursor-grabbing"
    >
      <GripVertical aria-hidden="true" className="size-4 shrink-0 text-muted-foreground/40 group-hover:text-muted-foreground" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-card-foreground">{exercise.name}</p>
        <p className="truncate text-xs text-muted-foreground">
          {copy.groups[exercise.muscleGroup] ?? exercise.muscleGroup} · {equipment[exercise.equipment] ?? exercise.equipment}
        </p>
      </div>
      {added > 0 && (
        <span
          className="shrink-0 rounded-md bg-beshaped-green/15 px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-beshaped-dark-green dark:text-beshaped-green"
          title={copy.addedTimes(added)}
        >
          {added === 1 ? copy.added : `×${added}`}
        </span>
      )}
      <button
        type="button"
        onClick={() => onAdd(exercise)}
        aria-label={copy.addNamed(exercise.name)}
        className="flex size-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-card hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Plus className="size-4" />
      </button>
    </li>
  );
}
