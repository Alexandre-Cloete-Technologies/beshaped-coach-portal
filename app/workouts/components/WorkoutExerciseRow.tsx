"use client";

import { useState } from "react";
import { AlertTriangle, GripVertical, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { useMessages } from "@/lib/i18n/LocaleProvider";
import type { CreateWorkoutExercise } from "../lib/useWorkoutEditor";

export const SET_SHORTCUTS = ["2", "3", "4", "5"];
/** Lowest reps first. */
export const REP_SHORTCUTS = ["4-6", "5", "8-10", "8-12", "10-12", "15-20"];

/**
 * One exercise in the workout. First line: drag handle, number, name, remove. Second line: sets and reps, each
 * as one-click shortcuts plus a field for anything else. Dragging starts only from the handle, so selecting
 * text in the fields never drags the row; the handle also moves the row with the arrow keys.
 */
export default function WorkoutExerciseRow({
  exercise,
  index,
  total,
  dragging,
  setsInvalid,
  onSets,
  onReps,
  onRemove,
  onMove,
  onDragStart,
  onDragOver,
  onDragEnd,
}: {
  exercise: CreateWorkoutExercise;
  index: number;
  total: number;
  dragging: boolean;
  setsInvalid: boolean;
  onSets: (value: string) => void;
  onReps: (value: string) => void;
  onRemove: () => void;
  onMove: (delta: -1 | 1) => void;
  onDragStart: () => void;
  onDragOver: (e: React.DragEvent) => void;
  onDragEnd: () => void;
}) {
  const [armed, setArmed] = useState(false);
  const copy = useMessages().workouts;
  const equipment = useMessages().equipment;
  const sets = exercise.sets ?? "";
  const reps = exercise.repsRange ?? "";

  return (
    <li
      draggable={armed}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = "move";
        onDragStart();
      }}
      onDragOver={onDragOver}
      onDragEnd={() => {
        setArmed(false);
        onDragEnd();
      }}
      className={cn(
        "rounded-xl border bg-card shadow-sm transition-colors",
        dragging ? "border-primary bg-primary/5" : "border-border"
      )}
    >
      <div className="flex items-center gap-3 px-3 pt-3">
        <button
          type="button"
          aria-label={copy.reorder(exercise.name, index + 1, total)}
          title={copy.reorderHint}
          onMouseDown={() => setArmed(true)}
          onMouseUp={() => setArmed(false)}
          onKeyDown={(e) => {
            if (e.key === "ArrowUp" || e.key === "ArrowDown") {
              e.preventDefault();
              const handle = e.currentTarget;
              onMove(e.key === "ArrowUp" ? -1 : 1);
              // Moving the row in the DOM can drop focus; keep it on this handle so the next press moves it again.
              requestAnimationFrame(() => handle.focus());
            }
          }}
          className="flex h-8 w-6 shrink-0 cursor-grab items-center justify-center rounded-md text-muted-foreground/60 transition-colors hover:bg-muted hover:text-foreground active:cursor-grabbing focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <GripVertical className="size-4" />
        </button>
        <span className="flex size-6 shrink-0 items-center justify-center rounded-md bg-muted text-xs font-medium tabular-nums text-muted-foreground">
          {index + 1}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-2">
            <p className="truncate text-sm font-medium text-card-foreground">{exercise.name}</p>
            {exercise.missing && (
              <span
                className="inline-flex shrink-0 items-center gap-1 rounded-sm bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-900 dark:bg-amber-900/40 dark:text-amber-200"
                title={copy.notInLibraryHint}
              >
                <AlertTriangle className="size-3" />
                {copy.notInLibrary}
              </span>
            )}
          </div>
          {!exercise.missing && (
            <p className="truncate text-xs text-muted-foreground">
              {copy.groups[exercise.muscleGroup] ?? exercise.muscleGroup} · {equipment[exercise.equipment] ?? exercise.equipment}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={onRemove}
          aria-label={copy.removeFromWorkout(exercise.name)}
          title={copy.removeHint}
          className="flex size-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-red-50 hover:text-red-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:hover:bg-red-900/20"
        >
          <X className="size-4" />
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-x-8 gap-y-3 px-3 pb-3 pl-[4.75rem] pt-2.5">
        <TargetField
          label={copy.sets}
          exerciseName={exercise.name}
          shortcuts={SET_SHORTCUTS}
          value={sets}
          onChange={onSets}
          inputMode="numeric"
          widthClass="w-12"
          invalid={setsInvalid}
        />
        <TargetField
          label={copy.reps}
          exerciseName={exercise.name}
          shortcuts={REP_SHORTCUTS}
          value={reps}
          onChange={onReps}
          widthClass="w-20"
        />
      </div>
    </li>
  );
}

/** A label, one-click shortcuts (the matching one highlighted) and a field for any other value. */
function TargetField({
  label,
  exerciseName,
  shortcuts,
  value,
  onChange,
  inputMode,
  widthClass,
  invalid = false,
}: {
  label: string;
  exerciseName: string;
  shortcuts: string[];
  value: string;
  onChange: (value: string) => void;
  inputMode?: "numeric";
  widthClass: string;
  invalid?: boolean;
}) {
  const current = value.trim();
  const copy = useMessages().workouts;
  return (
    <div className="flex items-center gap-2">
      <span className="shrink-0 text-xs font-medium text-muted-foreground">{label}</span>
      <div
        role="group"
        aria-label={copy.shortcutsFor(label, exerciseName)}
        className="inline-flex rounded-lg border border-border bg-muted/50 p-0.5"
      >
        {shortcuts.map((s) => {
          const active = current === s;
          return (
            <button
              key={s}
              type="button"
              aria-pressed={active}
              onClick={() => onChange(s)}
              className={cn(
                "h-7 min-w-8 rounded-md px-2 text-xs font-medium tabular-nums transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                active
                  ? "bg-action text-white shadow-sm"
                  : "text-muted-foreground hover:bg-card hover:text-foreground"
              )}
            >
              {s}
            </button>
          );
        })}
      </div>
      <input
        type="text"
        inputMode={inputMode}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-label={copy.fieldFor(label, exerciseName)}
        aria-invalid={invalid}
        placeholder="—"
        className={cn(
          "h-8 rounded-lg border bg-card px-2 text-center text-sm tabular-nums text-card-foreground placeholder:text-muted-foreground/60 focus:outline-none focus:ring-2",
          widthClass,
          invalid ? "border-destructive ring-2 ring-destructive/30 focus:ring-destructive/40" : "border-border focus:ring-ring"
        )}
      />
    </div>
  );
}
