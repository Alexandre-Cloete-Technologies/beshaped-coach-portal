"use client";

import { useEffect, useMemo, useState } from "react";
import { addDoc, collection, Timestamp } from "firebase/firestore";
import { X } from "lucide-react";
import { db } from "@/lib/firebase";
import { useSignedInCoach } from "@/lib/auth/AuthProvider";
import { useToast } from "@/lib/toast";
import { useMessages } from "@/lib/i18n/LocaleProvider";
import { Button } from "@/components/ui/button";
import ConfirmModal from "./ConfirmModal";
import EditableTitle from "./builder/EditableTitle";
import ExerciseLibraryRail from "../workouts/components/ExerciseLibraryRail";
import WorkoutExerciseRow from "../workouts/components/WorkoutExerciseRow";
import MuscleDistribution from "../workouts/components/MuscleDistribution";
import type { Exercise } from "../workouts/lib/exercise";
import { MAX_SETS, parseSets, type CreateWorkoutExercise } from "../workouts/lib/useWorkoutEditor";

/** An exercise as the program builder passes it in and gets it back (sets as a number). */
export interface ModalExercise {
  id: string;
  name: string;
  muscleGroup: string;
  musclesInvolved?: string[];
  equipment: string;
  difficulty: string;
  sets?: number;
  repsRange?: string;
}

interface WorkoutEditorModalProps {
  isOpen: boolean;
  workoutName: string;
  exercises: ModalExercise[];
  groupedExercises: Record<string, ModalExercise[]>;
  muscleGroupOrder: string[];
  loadingExercises: boolean;
  /** "Apply to day": hands the edited workout back to the program (the program still needs saving). */
  onClose: (result: { workoutName: string; exercises: ModalExercise[] }) => void;
  /** Cancel, × and Escape: close without applying (after asking, if something changed). */
  onCancel: () => void;
  /** After "Save to workout library" created a copy in the Workouts library. */
  onTemplateSaved?: () => void;
}

/** One row being edited here; the library supplies muscle group and equipment when it's drawn. */
type Row = { rowId: string; id: string; name: string; sets: string; repsRange: string; musclesInvolved?: string[] };

let rowCounter = 0;
const newRowId = () => `mrow-${Date.now().toString(36)}-${++rowCounter}`;

function snapshotOf(name: string, rows: Row[]) {
  return JSON.stringify([name.trim(), rows.map((r) => [r.id, r.sets.trim(), r.repsRange.trim()])]);
}

/**
 * Edits the workout on one day of a program, with the same library list, exercise rows (sets/reps shortcuts) and
 * checks as the workout builder. The day keeps its own copy: "Apply to day" changes only this program, and "Save
 * to workout library" also saves a copy to the Workouts library.
 */
export default function WorkoutEditorModal(props: WorkoutEditorModalProps) {
  // Mounted only while open, so each opening starts from the day's workout.
  if (!props.isOpen) return null;
  return <WorkoutEditorDialog {...props} />;
}

function WorkoutEditorDialog({
  workoutName,
  exercises,
  groupedExercises,
  muscleGroupOrder,
  loadingExercises,
  onClose,
  onCancel,
  onTemplateSaved,
}: WorkoutEditorModalProps) {
  const toast = useToast();
  const copy = useMessages().workouts;
  const equipmentLabels = useMessages().equipment;
  const { uid, role } = useSignedInCoach();

  const [initial] = useState(() => {
    const rows: Row[] = exercises.map((ex) => ({
      rowId: newRowId(),
      id: ex.id,
      name: ex.name,
      sets: ex.sets != null && ex.sets > 0 ? String(ex.sets) : "",
      repsRange: ex.repsRange ?? "",
      musclesInvolved: ex.musclesInvolved,
    }));
    return { name: workoutName || "", rows, snapshot: snapshotOf(workoutName || "", rows) };
  });
  const [name, setName] = useState(initial.name);
  const [rows, setRows] = useState<Row[]>(initial.rows);
  const [showSetErrors, setShowSetErrors] = useState(false);
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);
  const [savingCopy, setSavingCopy] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategories, setSelectedCategories] = useState<Set<string>>(new Set());

  const dirty = snapshotOf(name, rows) !== initial.snapshot;

  // The library as one list, in muscle-group order.
  const library = useMemo<Exercise[]>(
    () => muscleGroupOrder.flatMap((g) => (groupedExercises[g] ?? []) as unknown as Exercise[]),
    [groupedExercises, muscleGroupOrder]
  );
  const libraryById = useMemo(() => new Map(library.map((e) => [e.id, e])), [library]);
  const filteredLibrary = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return library.filter((ex) => {
      if (selectedCategories.size > 0 && !selectedCategories.has(ex.muscleGroup)) return false;
      if (!q) return true;
      return (
        ex.name.toLowerCase().includes(q) ||
        ex.muscleGroup.toLowerCase().includes(q) ||
        ex.equipment.toLowerCase().includes(q) ||
        // The words on screen too, when the portal is in Afrikaans
        (copy.groups[ex.muscleGroup] ?? "").toLowerCase().includes(q) ||
        (equipmentLabels[ex.equipment] ?? "").toLowerCase().includes(q)
      );
    });
  }, [library, searchQuery, selectedCategories, copy, equipmentLabels]);

  // What each row shows: muscle group and equipment from the library, or flagged if it's no longer there.
  const displayRows: CreateWorkoutExercise[] = rows.map((r) => {
    const fromLib = libraryById.get(r.id);
    return {
      id: r.id,
      rowId: r.rowId,
      name: r.name,
      muscleGroup: fromLib?.muscleGroup ?? "Other",
      equipment: fromLib?.equipment ?? "",
      difficulty: fromLib?.difficulty ?? "intermediate",
      musclesInvolved: r.musclesInvolved,
      sets: r.sets,
      repsRange: r.repsRange,
      missing: !loadingExercises && !fromLib,
    };
  });
  const totalSets = rows.reduce((sum, r) => sum + (parseSets(r.sets) ?? 0), 0);

  const requestCancel = () => (dirty ? setConfirmDiscard(true) : onCancel());

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !confirmDiscard) requestCancel();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  });

  const addFromLibrary = (ex: Exercise) =>
    setRows((prev) => [...prev, { rowId: newRowId(), id: ex.id, name: ex.name, sets: "3", repsRange: "8-12" }]);
  const update = (index: number, field: "sets" | "repsRange", value: string) =>
    setRows((prev) => prev.map((r, i) => (i === index ? { ...r, [field]: value } : r)));
  const removeAt = (index: number) => setRows((prev) => prev.filter((_, i) => i !== index));
  const moveRow = (index: number, delta: -1 | 1) =>
    setRows((prev) => {
      const to = index + delta;
      if (to < 0 || to >= prev.length) return prev;
      const next = [...prev];
      const [item] = next.splice(index, 1);
      next.splice(to, 0, item);
      return next;
    });
  const onDragOverRow = (e: React.DragEvent, index: number) => {
    e.preventDefault();
    if (draggedIndex === null || draggedIndex === index) return;
    setRows((prev) => {
      const next = [...prev];
      const [item] = next.splice(draggedIndex, 1);
      next.splice(index, 0, item);
      return next;
    });
    setDraggedIndex(index);
  };

  /** True when every row has 1–20 sets; otherwise marks the bad ones and says which. */
  const checkSets = () => {
    const bad = rows.filter((r) => parseSets(r.sets) === null);
    if (bad.length === 0) return true;
    setShowSetErrors(true);
    toast.error(bad.length === 1 ? copy.setsError(MAX_SETS, bad[0].name) : copy.setsErrorMany(MAX_SETS, bad.length));
    return false;
  };

  const toResult = (): ModalExercise[] =>
    displayRows.map((r) => ({
      id: r.id,
      name: r.name,
      muscleGroup: r.muscleGroup,
      musclesInvolved: r.musclesInvolved,
      equipment: r.equipment,
      difficulty: r.difficulty,
      sets: parseSets(r.sets) ?? undefined,
      repsRange: r.repsRange?.trim() || "",
    }));

  const applyToDay = () => {
    if (!checkSets()) return;
    onClose({ workoutName: name.trim() || "New Workout", exercises: toResult() });
  };

  const saveToLibrary = async () => {
    if (savingCopy || !checkSets()) return;
    if (rows.length === 0) {
      toast.error(copy.needOneExercise);
      return;
    }
    try {
      setSavingCopy(true);
      const now = Timestamp.now();
      const mapped = rows.map((r, idx) => ({
        exerciseId: r.id,
        exerciseName: r.name,
        order: idx + 1,
        targetSets: parseSets(r.sets) ?? 0,
        targetReps: r.repsRange.trim(),
      }));
      await addDoc(collection(db, "workouts"), {
        name: name.trim() || "New Workout",
        description: "",
        // The signed-in coach's uid and claim role: user links are uids (beshaped-backend#29).
        createdBy: uid,
        createdByRole: role,
        exercises: mapped,
        tags: [],
        estimatedDuration: mapped.length * 5,
        createdAt: now,
        updatedAt: now,
      });
      onTemplateSaved?.();
      toast.success(copy.savedToLibrary);
    } catch (error) {
      console.error("Error saving workout to the library:", error);
      toast.error(copy.saveToLibraryFailed);
    } finally {
      setSavingCopy(false);
    }
  };

  const dropProps = {
    onDragOver: (e: React.DragEvent<HTMLDivElement>) => {
      if (!e.dataTransfer.types.includes("exercise")) return;
      e.preventDefault();
      e.currentTarget.classList.add("bg-primary/5");
    },
    onDragLeave: (e: React.DragEvent<HTMLDivElement>) => e.currentTarget.classList.remove("bg-primary/5"),
    onDrop: (e: React.DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      e.currentTarget.classList.remove("bg-primary/5");
      const raw = e.dataTransfer.getData("exercise");
      if (!raw) return;
      try {
        addFromLibrary(JSON.parse(raw) as Exercise);
      } catch {
        /* not an exercise */
      }
    },
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="day-workout-name"
        className="flex h-[90vh] w-full max-w-[1400px] flex-col overflow-hidden rounded-xl border border-border bg-card shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-border px-6 py-4">
          <div className="min-w-0 flex-1">
            <p className="text-xs font-medium text-muted-foreground">{copy.dayWorkout}</p>
            <EditableTitle
              id="day-workout-name"
              label={copy.workoutName}
              value={name}
              onChange={setName}
              placeholder={copy.newWorkout}
              size="dialog"
            />
            <p className="mt-0.5 text-sm text-muted-foreground">
              {copy.exerciseCount(rows.length)} · {copy.setCount(totalSets)}
            </p>
          </div>
          <button
            type="button"
            onClick={requestCancel}
            aria-label={copy.close}
            className="flex size-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <X className="size-5" />
          </button>
        </div>

        {/* Body: library · workout · summary */}
        <div className="flex min-h-0 flex-1">
          <aside className="flex w-[280px] shrink-0 flex-col border-r border-border bg-card">
            <ExerciseLibraryRail
              library={library}
              loadingLibrary={loadingExercises}
              libraryError={false}
              reloadLibrary={() => {}}
              filteredLibrary={filteredLibrary}
              searchQuery={searchQuery}
              setSearchQuery={setSearchQuery}
              selectedCategories={selectedCategories}
              setSelectedCategories={setSelectedCategories}
              addFromLibrary={addFromLibrary}
              saveBlocked={false}
              workoutExercises={displayRows}
            />
          </aside>

          <div className="flex min-w-0 flex-1 flex-col overflow-y-auto bg-background p-6">
            <div {...dropProps} className="flex flex-1 flex-col rounded-xl transition-colors">
              {rows.length === 0 ? (
                <div className="flex min-h-[240px] flex-1 flex-col items-center justify-center rounded-xl border-2 border-dashed border-border bg-card/50 px-6 py-12 text-center">
                  <p className="text-sm font-medium text-card-foreground">{copy.noExercisesYet}</p>
                  <p className="mt-1 max-w-xs text-sm text-muted-foreground">{copy.noExercisesHint}</p>
                </div>
              ) : (
                <>
                  <ol className="space-y-2">
                    {displayRows.map((row, index) => (
                      <WorkoutExerciseRow
                        key={row.rowId}
                        exercise={row}
                        index={index}
                        total={rows.length}
                        dragging={draggedIndex === index}
                        setsInvalid={showSetErrors && parseSets(row.sets) === null}
                        onSets={(v) => update(index, "sets", v)}
                        onReps={(v) => update(index, "repsRange", v)}
                        onRemove={() => removeAt(index)}
                        onMove={(delta) => moveRow(index, delta)}
                        onDragStart={() => setDraggedIndex(index)}
                        onDragOver={(e) => onDragOverRow(e, index)}
                        onDragEnd={() => setDraggedIndex(null)}
                      />
                    ))}
                  </ol>
                  <div className="mt-2 flex min-h-20 flex-1 items-center justify-center rounded-xl border border-dashed border-border text-sm text-muted-foreground">
                    {copy.dropHere}
                  </div>
                </>
              )}
            </div>
          </div>

          <aside className="hidden w-72 shrink-0 overflow-y-auto border-l border-border p-5 xl:block">
            <MuscleDistribution rows={displayRows} />
          </aside>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border bg-muted/30 px-6 py-3">
          <div className="flex min-w-0 items-center gap-3">
            <Button variant="outline" onClick={saveToLibrary} disabled={savingCopy}>
              {savingCopy ? copy.saving : copy.saveToLibrary}
            </Button>
            <p className="hidden text-xs text-muted-foreground lg:block">
              {copy.saveToLibraryNote}
            </p>
          </div>
          <div className="flex items-center gap-3">
            {dirty && <span className="text-sm text-muted-foreground">{copy.notApplied}</span>}
            <Button variant="outline" onClick={requestCancel}>
              {copy.cancel}
            </Button>
            <Button onClick={applyToDay}>{copy.applyToDay}</Button>
          </div>
        </div>
      </div>

      <ConfirmModal
        isOpen={confirmDiscard}
        onClose={() => setConfirmDiscard(false)}
        onConfirm={onCancel}
        title={copy.discardDayTitle}
        message={copy.discardDayMessage}
        confirmLabel={copy.discard}
        confirmLoadingLabel={copy.closing}
        cancelLabel={copy.keepEditing}
      />
    </div>
  );
}
