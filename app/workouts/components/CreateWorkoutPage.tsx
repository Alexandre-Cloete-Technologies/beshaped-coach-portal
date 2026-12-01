"use client";

import WorkoutEditorView from "../components/WorkoutEditorView";
import { useWorkoutEditor, type InitialExerciseRef } from "../lib/useWorkoutEditor";
import { useMessages } from "@/lib/i18n/LocaleProvider";

export type { CreateWorkoutExercise, InitialExerciseRef } from "../lib/useWorkoutEditor";
export { toCreateWorkoutExercise } from "../lib/useWorkoutEditor";

export type CreateWorkoutPageProps = {
  initialWorkoutName?: string;
  initialDescription?: string;
  /** The saved rows of the workout being edited, matched against the exercise library once it loads. */
  initialExerciseRefs?: InitialExerciseRef[];
  /** If provided, save updates this workout doc instead of creating a new one. */
  existingWorkoutId?: string;
  /** The saved workout's creator; another coach's workout is saved as the signed-in coach's own copy. */
  ownerUid?: string | null;
};

/**
 * The workout builder page: create (/workouts/create) or edit (/workouts/[id]). After creating, it opens the new
 * workout; after editing, it stays and shows the saved name in the title.
 */
export default function CreateWorkoutPage({
  initialWorkoutName,
  initialDescription,
  initialExerciseRefs,
  existingWorkoutId,
  ownerUid,
}: CreateWorkoutPageProps = {}) {
  const editor = useWorkoutEditor({
    initialWorkoutName,
    initialDescription,
    initialExerciseRefs,
    existingWorkoutId,
    ownerUid,
  });

  const copy = useMessages().workouts;

  return (
    <WorkoutEditorView
      {...editor}
      submitLabel={editor.readOnly ? copy.saveAsMyCopy : editor.isEditing ? copy.saveChanges : copy.saveWorkout}
      breadcrumbs={[
        { label: copy.title, href: "/workouts" },
        { label: editor.isEditing ? editor.savedName || copy.untitledWorkout : copy.newWorkout },
      ]}
    />
  );
}
