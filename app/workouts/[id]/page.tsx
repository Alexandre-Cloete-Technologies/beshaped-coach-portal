"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { doc, getDoc } from "firebase/firestore";
import { buttonVariants } from "@/components/ui/button";
import { WorkoutBuilderMessage, WorkoutBuilderSkeleton } from "../components/BuilderSkeletons";
import CreateWorkoutPage from "../components/CreateWorkoutPage";
import { db } from "@/lib/firebase";
import { workoutOwnerUid } from "../lib/ownership";
import { useMessages } from "@/lib/i18n/LocaleProvider";

interface WorkoutExerciseRow {
  exerciseId: string;
  exerciseName: string;
  targetSets?: number;
  targetReps?: string;
}

interface WorkoutDetail {
  id: string;
  ownerUid: string | null;
  name: string;
  description: string;
  exercises: WorkoutExerciseRow[];
}

function parseWorkoutDoc(id: string, data: Record<string, unknown>): WorkoutDetail {
  const rawExercises = Array.isArray(data.exercises) ? data.exercises : [];
  const rows: WorkoutExerciseRow[] = rawExercises.map((exercise) => {
    const exerciseData =
      exercise && typeof exercise === "object" ? (exercise as Record<string, unknown>) : {};
    const exerciseId =
      typeof exerciseData.exerciseId === "string" ? exerciseData.exerciseId : "";
    const exerciseName =
      typeof exerciseData.exerciseName === "string" && exerciseData.exerciseName.trim()
        ? exerciseData.exerciseName.trim()
        : typeof exerciseData.name === "string" && exerciseData.name.trim()
          ? exerciseData.name.trim()
          : "Unnamed exercise";
    const targetSets =
      typeof exerciseData.targetSets === "number"
        ? exerciseData.targetSets
        : typeof exerciseData.sets === "number"
          ? exerciseData.sets
          : undefined;
    const targetReps =
      typeof exerciseData.targetReps === "string"
        ? exerciseData.targetReps
        : typeof exerciseData.repsRange === "string"
          ? exerciseData.repsRange
          : undefined;
    return { exerciseId, exerciseName, targetSets, targetReps };
  });

  return {
    id,
    ownerUid: workoutOwnerUid(data.createdBy),
    name:
      // Empty stays empty: the builder shows "Untitled workout" (translated) as the placeholder.
      typeof data.name === "string" ? data.name.trim() : "",
    description: typeof data.description === "string" ? data.description : "",
    exercises: rows,
  };
}

export default function WorkoutDetailPage() {
  const params = useParams();
  const id = typeof params.id === "string" ? params.id : "";
  // A new id remounts the content, so it starts from "loading" instead of showing the previous workout.
  return <WorkoutDetail key={id} id={id} />;
}

function WorkoutDetail({ id }: { id: string }) {
  const [loading, setLoading] = useState(Boolean(id));
  const [notFound, setNotFound] = useState(!id);
  const [loadFailed, setLoadFailed] = useState(false);
  const [workout, setWorkout] = useState<WorkoutDetail | null>(null);
  const copy = useMessages().workouts;

  useEffect(() => {
    if (!id) return;

    let cancelled = false;

    const load = async () => {
      try {
        const snap = await getDoc(doc(db, "workouts", id));
        if (cancelled) return;
        if (!snap.exists()) {
          setWorkout(null);
          setNotFound(true);
          return;
        }
        setWorkout(parseWorkoutDoc(snap.id, snap.data() as Record<string, unknown>));
      } catch (e) {
        console.error("Error loading workout:", e);
        if (!cancelled) {
          setWorkout(null);
          setLoadFailed(true);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    load();
    return () => {
      cancelled = true;
    };
  }, [id]);

  if (loading && !workout) return <WorkoutBuilderSkeleton />;

  if (notFound || loadFailed || !workout) {
    return (
      <WorkoutBuilderMessage
        breadcrumb={loadFailed ? copy.loadFailedCrumb : copy.notFoundCrumb}
        title={loadFailed ? copy.loadFailedWorkoutTitle : copy.notFoundTitle}
        actions={
          <Link href="/workouts" className={buttonVariants({ variant: "outline" })}>
            {copy.backToWorkouts}
          </Link>
        }
      >
        <p className="text-sm font-medium text-card-foreground">
          {loadFailed ? copy.loadFailedWorkoutText : copy.notFoundText}
        </p>
        <p className="mt-1 text-sm text-muted-foreground">
          {loadFailed ? copy.loadFailedHint : copy.notFoundHint}
        </p>
      </WorkoutBuilderMessage>
    );
  }

  return (
    <CreateWorkoutPage
      existingWorkoutId={workout.id}
      initialWorkoutName={workout.name}
      initialDescription={workout.description}
      ownerUid={workout.ownerUid}
      initialExerciseRefs={workout.exercises.map((r) => ({
        exerciseId: r.exerciseId,
        exerciseName: r.exerciseName,
        targetSets: r.targetSets,
        targetReps: r.targetReps,
      }))}
    />
  );
}
