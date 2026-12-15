"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  addDoc,
  collection,
  doc,
  getDocs,
  Timestamp,
  updateDoc,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useSignedInCoach } from "@/lib/auth/AuthProvider";
import { useLeaveGuard } from "@/lib/useLeaveGuard";
import { useToast } from "@/lib/toast";
import { useMessages } from "@/lib/i18n/LocaleProvider";
import { Exercise, exerciseGroupFromDoc } from "./exercise";
import { canEditWorkout } from "./ownership";
import { ModalExercise } from "../../components/WorkoutEditorModal";

/**
 * One row of the workout being edited. Sets are free text in the editor (like reps) and checked when saving.
 * `rowId` is this row's own key, so React keeps inputs attached to the right row after a reorder (the same
 * exercise can be in a workout twice). `missing` marks a saved exercise that's no longer in the library: it's
 * kept as it was, not dropped.
 */
export type CreateWorkoutExercise = Omit<ModalExercise, "sets"> & {
  rowId: string;
  sets?: string;
  missing?: boolean;
};

let rowCounter = 0;
function newRowId(): string {
  rowCounter += 1;
  return `row-${Date.now().toString(36)}-${rowCounter}`;
}

export function toCreateWorkoutExercise(ex: Exercise): CreateWorkoutExercise {
  return {
    ...ex,
    rowId: newRowId(),
    sets: "3",
    repsRange: "8-12",
  };
}

export const MAX_SETS = 20;

/** A whole number of sets from 1 to MAX_SETS, or null when the text isn't one. */
export function parseSets(s: string | undefined): number | null {
  const text = String(s ?? "").trim();
  if (!/^\d+$/.test(text)) return null;
  const n = Number(text);
  return n >= 1 && n <= MAX_SETS ? n : null;
}

export type InitialExerciseRef = {
  exerciseId: string;
  /** The name stored on the workout, shown if the exercise is no longer in the library. */
  exerciseName?: string;
  targetSets?: number;
  targetReps?: string;
};

export type UseWorkoutEditorOptions = {
  initialWorkoutName?: string;
  initialDescription?: string;
  /**
   * The saved rows of the workout being edited, matched against the exercise library once it loads.
   */
  initialExerciseRefs?: InitialExerciseRef[];
  /** If provided, save updates this workout doc instead of creating a new one. */
  existingWorkoutId?: string;
  /** The saved workout's creator (see ownership.ts); null for a shared workout. */
  ownerUid?: string | null;
};

/** What decides whether there are unsaved changes: name, description and each row's exercise, sets and reps. */
function snapshotOf(name: string, description: string, rows: CreateWorkoutExercise[]): string {
  return JSON.stringify({
    name: name.trim(),
    description: description.trim(),
    rows: rows.map((r) => [r.id, (r.sets ?? "").trim(), (r.repsRange ?? "").trim()]),
  });
}

function exerciseFromDoc(id: string, data: Record<string, unknown>): Exercise {
  return {
    id,
    name: (data.name as string) || "Unnamed Exercise",
    muscleGroup: exerciseGroupFromDoc(data),
    equipment: (data.equipment as string) || "None",
    difficulty: (data.difficulty as Exercise["difficulty"]) || "intermediate",
  };
}

export function useWorkoutEditor({
  initialWorkoutName = "",
  initialDescription = "",
  initialExerciseRefs,
  existingWorkoutId,
  ownerUid = null,
}: UseWorkoutEditorOptions = {}) {
  const toast = useToast();
  const copy = useMessages().workouts;
  const equipmentLabels = useMessages().equipment;
  const router = useRouter();
  const { uid, role } = useSignedInCoach();
  const isEditing = Boolean(existingWorkoutId);
  // Another coach's workout: it can be changed here, but saving makes the signed-in coach's own copy.
  const readOnly = isEditing && !canEditWorkout(ownerUid, uid, role);
  const hasSavedRows = Boolean(initialExerciseRefs?.length);

  const [workoutName, setWorkoutName] = useState(initialWorkoutName);
  // The name as last saved, for the page title and breadcrumb.
  const [savedName, setSavedName] = useState(initialWorkoutName);
  const [description, setDescription] = useState(initialDescription);
  const [workoutExercises, setWorkoutExercises] = useState<CreateWorkoutExercise[]>([]);
  // What was last loaded or saved; null until the saved rows are in, so nothing counts as a change before that.
  const [baseline, setBaseline] = useState<string | null>(() =>
    hasSavedRows ? null : snapshotOf(initialWorkoutName, initialDescription, [])
  );

  const [library, setLibrary] = useState<Exercise[]>([]);
  const [loadingLibrary, setLoadingLibrary] = useState(true);
  const [libraryError, setLibraryError] = useState(false);
  const [libraryReloadKey, setLibraryReloadKey] = useState(0);
  const hydrated = useRef(!hasSavedRows);

  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategories, setSelectedCategories] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);
  const [nameError, setNameError] = useState(false);
  // Show invalid sets only after a save attempt, not while the coach is still typing.
  const [showSetErrors, setShowSetErrors] = useState(false);
  const workoutNameInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let cancelled = false;
    const fetchExercises = async () => {
      try {
        setLoadingLibrary(true);
        setLibraryError(false);
        const snapshot = await getDocs(collection(db, "exercises"));
        if (cancelled) return;
        const fetched = snapshot.docs.map((d) => exerciseFromDoc(d.id, d.data()));
        setLibrary(fetched);

        // Fill in the saved rows once. A row whose exercise left the library is kept with its saved name.
        if (!hydrated.current && initialExerciseRefs) {
          hydrated.current = true;
          const byId = new Map(fetched.map((e) => [e.id, e]));
          const rows: CreateWorkoutExercise[] = initialExerciseRefs.map((ref) => {
            const sets = ref.targetSets != null && ref.targetSets > 0 ? String(ref.targetSets) : "";
            const reps = ref.targetReps ?? "";
            const ex = byId.get(ref.exerciseId);
            if (ex) return { ...ex, rowId: newRowId(), sets, repsRange: reps };
            return {
              id: ref.exerciseId,
              name: ref.exerciseName?.trim() || "Unknown exercise",
              muscleGroup: "Other",
              equipment: "",
              difficulty: "intermediate",
              rowId: newRowId(),
              sets,
              repsRange: reps,
              missing: true,
            };
          });
          setWorkoutExercises(rows);
          setBaseline(snapshotOf(initialWorkoutName, initialDescription, rows));
        }
      } catch (e) {
        console.error("Error fetching exercises:", e);
        if (!cancelled) {
          setLibrary([]);
          setLibraryError(true);
        }
      } finally {
        if (!cancelled) setLoadingLibrary(false);
      }
    };
    void fetchExercises();
    return () => {
      cancelled = true;
    };
    // The saved rows are read once; a reload only refetches the library.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [libraryReloadKey]);

  const dirty = baseline !== null && snapshotOf(workoutName, description, workoutExercises) !== baseline;
  const guard = useLeaveGuard(dirty && !saving);

  /** Saving an edited workout before its rows are loaded would wipe them, so it waits for the library. */
  const saveBlocked = isEditing && baseline === null;

  const filteredLibrary = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const hasCategoryFilter = selectedCategories.size > 0;
    return library.filter((ex) => {
      if (hasCategoryFilter && !selectedCategories.has(ex.muscleGroup)) {
        return false;
      }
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

  const libraryCategoryCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const ex of library) {
      counts[ex.muscleGroup] = (counts[ex.muscleGroup] ?? 0) + 1;
    }
    return counts;
  }, [library]);

  const toggleCategory = (cat: string) => {
    setSelectedCategories((prev) => {
      const next = new Set(prev);
      if (next.has(cat)) {
        next.delete(cat);
      } else {
        next.add(cat);
      }
      return next;
    });
  };

  const addFromLibrary = (ex: Exercise) => {
    setWorkoutExercises((prev) => [...prev, toCreateWorkoutExercise(ex)]);
  };

  const removeAt = (index: number) => {
    setWorkoutExercises((prev) => prev.filter((_, i) => i !== index));
  };

  const updateExercise = (index: number, field: "sets" | "repsRange", value: string) => {
    setWorkoutExercises((prev) =>
      prev.map((ex, i) => (i === index ? { ...ex, [field]: value } : ex))
    );
  };

  const setsInvalid = (row: CreateWorkoutExercise) => showSetErrors && parseSets(row.sets) === null;

  const onDragStartRow = (index: number) => setDraggedIndex(index);
  const onDragOverRow = (e: React.DragEvent, index: number) => {
    e.preventDefault();
    if (draggedIndex === null || draggedIndex === index) return;
    setWorkoutExercises((prev) => {
      const next = [...prev];
      const [item] = next.splice(draggedIndex, 1);
      next.splice(index, 0, item);
      return next;
    });
    setDraggedIndex(index);
  };
  const onDragEndRow = () => setDraggedIndex(null);

  /** Moves a row up or down by one (the keyboard alternative to dragging). */
  const moveRow = (index: number, delta: -1 | 1) => {
    setWorkoutExercises((prev) => {
      const to = index + delta;
      if (to < 0 || to >= prev.length) return prev;
      const next = [...prev];
      const [item] = next.splice(index, 1);
      next.splice(to, 0, item);
      return next;
    });
  };

  const onDropBuilder = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.classList.remove("bg-primary/5");
    const raw = e.dataTransfer.getData("exercise");
    if (raw) {
      try {
        const ex = JSON.parse(raw) as Exercise;
        addFromLibrary(ex);
      } catch {
        /* ignore */
      }
    }
  };

  const handleSave = async () => {
    if (saving || saveBlocked) return;
    const name = workoutName.trim();
    if (!name) {
      setNameError(true);
      workoutNameInputRef.current?.focus();
      return;
    }
    setNameError(false);

    const badSets = workoutExercises.filter((ex) => parseSets(ex.sets) === null);
    if (badSets.length > 0) {
      setShowSetErrors(true);
      toast.error(
        badSets.length === 1
          ? copy.setsError(MAX_SETS, badSets[0].name)
          : copy.setsErrorMany(MAX_SETS, badSets.length)
      );
      return;
    }
    setShowSetErrors(false);

    try {
      setSaving(true);
      const now = Timestamp.now();
      const mappedExercises = workoutExercises.map((exercise, idx) => ({
        exerciseId: exercise.id,
        exerciseName: exercise.name,
        order: idx + 1,
        targetSets: parseSets(exercise.sets) ?? 0,
        targetReps: exercise.repsRange?.trim() || "",
      }));
      if (existingWorkoutId && !readOnly) {
        await updateDoc(doc(db, "workouts", existingWorkoutId), {
          name,
          description: description.trim(),
          exercises: mappedExercises,
          estimatedDuration: mappedExercises.length * 5,
          updatedAt: now,
        });
        setSavedName(name);
        setBaseline(snapshotOf(name, description, workoutExercises));
        toast.success(copy.changesSaved);
        setSaving(false);
      } else {
        const ref = await addDoc(collection(db, "workouts"), {
          name,
          description: description.trim(),
          // The signed-in coach's uid and claim role: user links are uids (beshaped-backend#29).
          createdBy: uid,
          createdByRole: role,
          exercises: mappedExercises,
          tags: [],
          estimatedDuration: mappedExercises.length * 5,
          createdAt: now,
          updatedAt: now,
        });
        toast.success(readOnly ? copy.copySaved : copy.workoutCreated);
        guard.allowNavigation();
        router.push(`/workouts/${ref.id}`);
      }
    } catch (err) {
      console.error("Error saving workout:", err);
      toast.error(copy.saveFailed);
      setSaving(false);
    }
  };

  return {
    isEditing,
    readOnly,
    savedName,
    workoutName,
    setWorkoutName,
    description,
    setDescription,
    nameError,
    setNameError,
    workoutNameInputRef,

    workoutExercises,
    addFromLibrary,
    removeAt,
    updateExercise,
    setsInvalid,

    library,
    loadingLibrary,
    libraryError,
    reloadLibrary: () => setLibraryReloadKey((k) => k + 1),
    filteredLibrary,
    libraryCategoryCounts,

    searchQuery,
    setSearchQuery,
    selectedCategories,
    setSelectedCategories,
    toggleCategory,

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
    leaveGuard: guard,
  };
}

export type WorkoutEditorState = ReturnType<typeof useWorkoutEditor>;
