"use client";

import Link from "next/link";
import { Dumbbell, Info, Users } from "lucide-react";
import BuilderLayout from "../../components/builder/BuilderLayout";
import EditableTitle from "../../components/builder/EditableTitle";
import FormSection from "../../components/FormSection";
import ConfirmModal from "../../components/ConfirmModal";
import type { BreadcrumbItem } from "../../components/Breadcrumbs";
import { Button, buttonVariants } from "@/components/ui/button";
import { useMessages } from "@/lib/i18n/LocaleProvider";
import { parseSets, type WorkoutEditorState } from "../lib/useWorkoutEditor";
import ExerciseLibraryRail from "./ExerciseLibraryRail";
import WorkoutExerciseRow from "./WorkoutExerciseRow";
import MuscleDistribution from "./MuscleDistribution";
import { ExerciseRowsSkeleton } from "./BuilderSkeletons";

export type WorkoutEditorViewProps = WorkoutEditorState & {
  submitLabel: string;
  breadcrumbs: BreadcrumbItem[];
};

/**
 * The workout builder: exercise library on the left, the workout's exercises in the middle (sets and reps with
 * one-click shortcuts), description and totals on the right. Same layout as the program builder.
 */
export default function WorkoutEditorView(props: WorkoutEditorViewProps) {
  const {
    submitLabel,
    breadcrumbs,
    workoutName,
    setWorkoutName,
    description,
    setDescription,
    nameError,
    setNameError,
    workoutNameInputRef,
    workoutExercises,
    removeAt,
    updateExercise,
    setsInvalid,
    draggedIndex,
    onDragStartRow,
    onDragOverRow,
    onDragEndRow,
    onDropBuilder,
    moveRow,
    dirty,
    saving,
    saveBlocked,
    handleSave,
    leaveGuard,
  } = props;
  const copy = useMessages().workouts;

  const exerciseCount = workoutExercises.length;
  const totalSets = workoutExercises.reduce((sum, ex) => sum + (parseSets(ex.sets) ?? 0), 0);
  // A saved workout's rows come in with the exercise library: placeholders until then, a note if it failed.
  const rowsLoading = saveBlocked && props.loadingLibrary;
  const rowsUnavailable = saveBlocked && props.libraryError;
  const meta = rowsLoading ? copy.loadingExercises : `${copy.exerciseCount(exerciseCount)} · ${copy.setCount(totalSets)}`;

  // Library exercises can be dropped anywhere on the canvas; a row being reordered isn't a drop.
  const dropProps = {
    onDragOver: (e: React.DragEvent<HTMLDivElement>) => {
      if (!e.dataTransfer.types.includes("exercise")) return;
      e.preventDefault();
      e.currentTarget.classList.add("bg-primary/5");
    },
    onDragLeave: (e: React.DragEvent<HTMLDivElement>) => e.currentTarget.classList.remove("bg-primary/5"),
    onDrop: onDropBuilder,
  };

  return (
    <>
      <BuilderLayout
        rail={<ExerciseLibraryRail {...props} />}
        breadcrumbs={breadcrumbs}
        title={
          <EditableTitle
            id="workout-name"
            label={copy.workoutName}
            value={workoutName}
            onChange={(v) => {
              setWorkoutName(v);
              setNameError(false);
            }}
            placeholder={copy.untitledWorkout}
            error={nameError ? copy.nameRequired : null}
            inputRef={workoutNameInputRef}
            autoFocus={!props.isEditing}
          />
        }
        meta={meta}
        actions={
          <>
            {dirty && <span className="text-sm text-muted-foreground">{copy.unsavedChanges}</span>}
            <Link href="/workouts" className={buttonVariants({ variant: "outline" })}>
              {copy.cancel}
            </Link>
            <Button
              onClick={handleSave}
              disabled={saving || saveBlocked}
              title={saveBlocked ? copy.waitingForLibrary : undefined}
            >
              {saving ? copy.saving : submitLabel}
            </Button>
          </>
        }
        details={
          <FormSection id="details" title={copy.details}>
            <label htmlFor="workout-description" className="mb-1.5 block text-xs font-medium text-muted-foreground">
              {copy.descriptionLabel}
            </label>
            <textarea
              id="workout-description"
              rows={4}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={copy.descriptionPlaceholder}
              className="w-full resize-y rounded-lg border border-border bg-card px-3 py-2 text-sm text-card-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            />
            <dl className="mt-5 grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-border bg-border">
              <div className="bg-card px-3 py-2.5">
                <dt className="text-xs text-muted-foreground">{copy.exercises}</dt>
                <dd className="mt-0.5 text-lg font-semibold tabular-nums text-card-foreground">{exerciseCount}</dd>
              </div>
              <div className="bg-card px-3 py-2.5">
                <dt className="text-xs text-muted-foreground">{copy.totalSets}</dt>
                <dd className="mt-0.5 text-lg font-semibold tabular-nums text-card-foreground">{totalSets}</dd>
              </div>
            </dl>
            <div className="mt-5 border-t border-border pt-4">
              <MuscleDistribution rows={workoutExercises} />
            </div>
            <p className="mt-5 flex gap-2 border-t border-border pt-4 text-xs text-muted-foreground">
              <Info className="mt-px size-3.5 shrink-0" aria-hidden="true" />
              {copy.copiesNote}
            </p>
          </FormSection>
        }
      >
        {props.readOnly && (
          <div
            role="status"
            className="mb-4 flex items-start gap-3 rounded-xl border border-border bg-card px-4 py-3 text-sm text-card-foreground shadow-sm"
          >
            <Users className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <p>
              <span className="font-medium">{copy.otherCoachTitle}</span>{" "}
              <span className="text-muted-foreground">{copy.otherCoachHint}</span>
            </p>
          </div>
        )}
        <div {...dropProps} className="flex flex-1 flex-col rounded-xl transition-colors">
          {rowsLoading ? (
            <ExerciseRowsSkeleton />
          ) : rowsUnavailable ? (
            <div className="flex min-h-[320px] flex-1 flex-col items-center justify-center rounded-xl border-2 border-dashed border-border bg-card/50 px-6 py-12 text-center">
              <p className="text-sm font-medium text-card-foreground">{copy.rowsUnavailableTitle}</p>
              <p className="mt-1 max-w-xs text-sm text-muted-foreground">{copy.rowsUnavailableHint}</p>
            </div>
          ) : exerciseCount === 0 ? (
            <div className="flex min-h-[320px] flex-1 flex-col items-center justify-center rounded-xl border-2 border-dashed border-border bg-card/50 px-6 py-12 text-center">
              <div className="mb-3 flex size-12 items-center justify-center rounded-xl bg-muted text-muted-foreground">
                <Dumbbell className="size-6" />
              </div>
              <p className="text-sm font-medium text-card-foreground">{copy.noExercisesYet}</p>
              <p className="mt-1 max-w-xs text-sm text-muted-foreground">{copy.noExercisesHint}</p>
            </div>
          ) : (
            <>
              <ol className="space-y-2">
                {workoutExercises.map((exercise, index) => (
                  <WorkoutExerciseRow
                    key={exercise.rowId}
                    exercise={exercise}
                    index={index}
                    total={exerciseCount}
                    dragging={draggedIndex === index}
                    setsInvalid={setsInvalid(exercise)}
                    onSets={(v) => updateExercise(index, "sets", v)}
                    onReps={(v) => updateExercise(index, "repsRange", v)}
                    onRemove={() => removeAt(index)}
                    onMove={(delta) => moveRow(index, delta)}
                    onDragStart={() => onDragStartRow(index)}
                    onDragOver={(e) => onDragOverRow(e, index)}
                    onDragEnd={onDragEndRow}
                  />
                ))}
              </ol>
              {/* Fills the rest of the screen, so there's always a big target to drop on. */}
              <div className="mt-2 flex min-h-24 flex-1 items-center justify-center rounded-xl border border-dashed border-border text-sm text-muted-foreground">
                {copy.dropHere}
              </div>
            </>
          )}
        </div>
      </BuilderLayout>

      <ConfirmModal
        isOpen={leaveGuard.pendingHref !== null}
        onClose={leaveGuard.stay}
        onConfirm={leaveGuard.leave}
        title={copy.discardTitle}
        message={copy.discardMessage}
        confirmLabel={copy.discard}
        confirmLoadingLabel={copy.leaving}
        cancelLabel={copy.keepEditing}
      />
    </>
  );
}
