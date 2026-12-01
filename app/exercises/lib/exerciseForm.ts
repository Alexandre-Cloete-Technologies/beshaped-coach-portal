import { serverTimestamp, type DocumentData } from "firebase/firestore";
import { getCategoryFromMuscle, muscleCategoryDetails } from "@/lib/exerciseConstants";

/** What the add and edit pages let a coach change on an exercise. */
export interface ExerciseFormValues {
  name: string;
  equipment: string;
  description: string;
  musclesInvolved: string[];
  secondaryMuscles: string[];
  formTextInstructions: string;
  videoUrl: string;
  anatomyExerciseWalkthrough: string;
}

export const emptyExerciseValues: ExerciseFormValues = {
  name: "",
  equipment: "",
  description: "",
  musclesInvolved: [],
  secondaryMuscles: [],
  formTextInstructions: "",
  videoUrl: "",
  anatomyExerciseWalkthrough: "",
};

export function sameValues(a: ExerciseFormValues, b: ExerciseFormValues): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

const CANONICAL_MUSCLE: Record<string, string> = Object.fromEntries(
  muscleCategoryDetails.flatMap(({ muscles }) => muscles.map((m) => [m.toLowerCase(), m]))
);

/** Known muscle names only, spelled as in the muscle list, without duplicates. */
function sanitizeMuscles(muscles: unknown): string[] {
  if (!Array.isArray(muscles)) return [];
  const out = new Set<string>();
  for (const m of muscles) {
    const canonical = CANONICAL_MUSCLE[String(m).toLowerCase().trim()];
    if (canonical) out.add(canonical);
  }
  return [...out];
}

const asText = (v: unknown) => (typeof v === "string" ? v : "");

/** Form values from a stored exercise (older docs use primaryMuscles / anatomyVideoUrl). */
export function valuesFromDoc(data: DocumentData): ExerciseFormValues {
  const primary = sanitizeMuscles(data.musclesInvolved ?? data.primaryMuscles);
  return {
    name: asText(data.name),
    equipment: asText(data.equipment),
    description: asText(data.description),
    musclesInvolved: primary,
    // A muscle is primary or secondary, never both.
    secondaryMuscles: sanitizeMuscles(data.secondaryMuscles).filter((m) => !primary.includes(m)),
    formTextInstructions: asText(data.formTextInstructions),
    videoUrl: asText(data.videoUrl),
    anatomyExerciseWalkthrough: asText(data.anatomyExerciseWalkthrough) || asText(data.anatomyVideoUrl),
  };
}

/** The exercise's muscle group: the category of its first primary (or secondary) muscle. */
export function resolveMuscleGroup(values: ExerciseFormValues, fallback = "Other"): string {
  const first = values.musclesInvolved[0] || values.secondaryMuscles[0];
  if (!first) return fallback;
  const match = muscleCategoryDetails.find(({ muscles }) => muscles.includes(first));
  return match?.category ?? getCategoryFromMuscle(first) ?? fallback;
}

/**
 * A new exercise doc. Keeps every field the add dialog used to write (same names and empty defaults, so readers
 * see the same shape), plus muscleGroup and formTextInstructions, which the edit page already writes.
 */
export function createPayload(values: ExerciseFormValues) {
  return {
    name: values.name.trim(),
    description: values.description.trim(),
    instructions: { setup: "", posture: "", execution: "", breathing: "", control: "" },
    videoUrl: values.videoUrl.trim(),
    anatomyExerciseWalkthrough: values.anatomyExerciseWalkthrough.trim(),
    thumbnailUrl: "",
    anatomicalIllustration: "",
    musclesInvolved: values.musclesInvolved,
    secondaryMuscles: values.secondaryMuscles,
    equipment: values.equipment,
    category: "",
    tips: [] as string[],
    muscleGroup: resolveMuscleGroup(values),
    formTextInstructions: values.formTextInstructions.trim(),
    createdAt: serverTimestamp(),
    createdBy: "coach",
  };
}

/**
 * The fields the edit page updates, as before the add/edit pages were merged, except `difficulty`: nothing edits
 * it any more, so it's left as stored instead of being rewritten with the "intermediate" default.
 */
export function updatePayload(values: ExerciseFormValues, previousMuscleGroup: string) {
  return {
    name: values.name.trim(),
    description: values.description.trim() || null,
    equipment: values.equipment || "None",
    videoUrl: values.videoUrl.trim() || null,
    anatomyExerciseWalkthrough: values.anatomyExerciseWalkthrough.trim() || null,
    muscleGroup: resolveMuscleGroup(values, previousMuscleGroup || "Other"),
    musclesInvolved: values.musclesInvolved,
    secondaryMuscles: values.secondaryMuscles,
    formTextInstructions: values.formTextInstructions.trim() || null,
    updatedAt: serverTimestamp(),
  };
}
