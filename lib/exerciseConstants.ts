export const equipmentOptions = [
  "Barbell",
  "Dumbbells",
  "Cable Machine",
  "Machine",
  "Bodyweight",
  "Kettlebell",
  "Resistance Bands",
  "Medicine Ball",
  "Pull-up Bar",
  "Bench",
  "Other",
];

export const muscleCategoryDetails: Array<{ category: string; muscles: string[] }> = [
  { category: "Chest", muscles: ["Upper chest", "Chest"] },
  { category: "Back", muscles: ["Back", "Traps", "Upper back", "Mid back", "Lats", "Erectors"] },
  { category: "Shoulders", muscles: ["Front delts", "Side delts", "Rear delts"] },
  { category: "Arms", muscles: ["Biceps", "Triceps", "Forearms"] },
  { category: "Core", muscles: ["Abs"] },
  { category: "Cardio", muscles: ["Cardio"] },
  { category: "Legs", muscles: ["Quads", "Hamstrings", "Calves", "Glutes"] },
  { category: "Neck", muscles: ["Neck"] },
];

/**
 * The muscle groups exercises are filed under, in the order every list and filter shows them. "Other" is last and
 * catches anything that doesn't match.
 */
export const MUSCLE_GROUP_ORDER = [
  "Chest",
  "Back",
  "Shoulders",
  "Arms",
  "Legs",
  "Core",
  "Full Body",
  "Cardio",
  "Neck",
  "Other",
] as const;

export type MuscleGroup = (typeof MUSCLE_GROUP_ORDER)[number];

/**
 * Words found in older or imported exercises, mapped to their group. The portal's own muscle list
 * (muscleCategoryDetails) is checked first, so it wins where they differ (e.g. rear delts are Shoulders).
 */
export const muscleToCategory: Record<string, MuscleGroup> = {
  // Chest
  chest: "Chest",
  pectorals: "Chest",
  pecs: "Chest",
  "upper chest": "Chest",
  "lower chest": "Chest",
  // Back
  back: "Back",
  lats: "Back",
  "latissimus dorsi": "Back",
  rhomboids: "Back",
  traps: "Back",
  trapezius: "Back",
  "lower back": "Back",
  "erector spinae": "Back",
  erectors: "Back",
  "upper back": "Back",
  "mid back": "Back",
  // Shoulders
  shoulders: "Shoulders",
  delts: "Shoulders",
  deltoids: "Shoulders",
  "front delts": "Shoulders",
  "side delts": "Shoulders",
  "rear delts": "Shoulders",
  "lateral delts": "Shoulders",
  "anterior deltoid": "Shoulders",
  "posterior deltoid": "Shoulders",
  "rotator cuff": "Shoulders",
  // Arms
  arms: "Arms",
  biceps: "Arms",
  bicep: "Arms",
  triceps: "Arms",
  tricep: "Arms",
  forearms: "Arms",
  forearm: "Arms",
  brachialis: "Arms",
  wrists: "Arms",
  // Legs
  legs: "Legs",
  quads: "Legs",
  quadriceps: "Legs",
  hamstrings: "Legs",
  glutes: "Legs",
  gluteus: "Legs",
  calves: "Legs",
  calf: "Legs",
  "hip flexors": "Legs",
  adductors: "Legs",
  abductors: "Legs",
  thighs: "Legs",
  "lower body": "Legs",
  // Core
  core: "Core",
  abs: "Core",
  abdominals: "Core",
  obliques: "Core",
  "lower abs": "Core",
  "upper abs": "Core",
  "transverse abdominis": "Core",
  hip: "Core",
  pelvis: "Core",
  // Full body
  "full body": "Full Body",
  compound: "Full Body",
  "total body": "Full Body",
  "whole body": "Full Body",
  // Cardio
  cardio: "Cardio",
  cardiovascular: "Cardio",
  heart: "Cardio",
  conditioning: "Cardio",
  endurance: "Cardio",
  // Neck
  neck: "Neck",
  cervical: "Neck",
};

const GROUP_BY_LOWER = new Map(MUSCLE_GROUP_ORDER.map((g) => [g.toLowerCase(), g] as const));
const PORTAL_MUSCLE_GROUP = new Map(
  muscleCategoryDetails.flatMap(({ category, muscles }) =>
    muscles.map((m) => [m.toLowerCase(), category as MuscleGroup] as const)
  )
);

/**
 * The group a muscle (or a group name) belongs to, e.g. "Biceps" → Arms, "Rear delts" → Shoulders. Checks, in
 * order: a group name, the portal's muscle list, the word list, then partial words of 4+ letters ("upper traps").
 */
export function getCategoryFromMuscle(muscle: string): MuscleGroup {
  const normalized = (muscle ?? "").toLowerCase().trim();
  if (!normalized) return "Other";
  const asGroup = GROUP_BY_LOWER.get(normalized);
  if (asGroup) return asGroup;
  const portal = PORTAL_MUSCLE_GROUP.get(normalized);
  if (portal) return portal;
  if (muscleToCategory[normalized]) return muscleToCategory[normalized];
  if (normalized.length >= 4) {
    for (const [key, group] of Object.entries(muscleToCategory)) {
      if (key.length >= 4 && (normalized.includes(key) || key.includes(normalized))) return group;
    }
  }
  return "Other";
}

/**
 * Fields older exercise documents use for their muscle, most authoritative first: `muscleGroup` is what the
 * exercise form saves, so it wins over the muscle lists.
 */
const MUSCLE_FIELD_KEYS = [
  "muscleGroup",
  "muscle_group",
  "musclesInvolved",
  "primaryMuscles",
  "primaryMuscle",
  "primary_muscle",
  "muscles_involved",
  "muscle",
  "muscles",
  "target",
  "bodyPart",
  "muscleGroups",
  "muscle_groups",
  "secondaryMuscles",
  "category",
  "primaryGroup",
] as const;

/** A string from a field that may hold a string, a list or an object with a name. */
function textOf(value: unknown): string {
  if (value == null) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) return value.length > 0 ? textOf(value[0]) : "";
  if (typeof value === "object") {
    const o = value as Record<string, unknown>;
    const n = o.name ?? o.title ?? o.slug ?? o.label;
    return typeof n === "string" ? n : "";
  }
  return "";
}

/** The muscle an exercise document names, from the first field that has one. */
export function rawMuscleFromExerciseDoc(data: Record<string, unknown>): string {
  for (const key of MUSCLE_FIELD_KEYS) {
    const text = textOf(data[key]).trim();
    if (text) return text;
  }
  return "";
}

/** The group an exercise document is filed under; the one rule every exercise list uses. */
export function exerciseGroupFromDoc(data: Record<string, unknown>): MuscleGroup {
  return getCategoryFromMuscle(rawMuscleFromExerciseDoc(data));
}
