import { MUSCLE_GROUP_ORDER } from "@/lib/exerciseConstants";

/** Exercise row from Firestore / library, normalized for workout UIs. */
export interface Exercise {
  id: string;
  name: string;
  muscleGroup: string;
  musclesInvolved?: string[];
  equipment: string;
  difficulty: "beginner" | "intermediate" | "advanced";
}

/** The muscle groups in display order; the shared list from lib/exerciseConstants (includes Neck). */
export const muscleGroupOrder: string[] = [...MUSCLE_GROUP_ORDER];

export { getCategoryFromMuscle, exerciseGroupFromDoc } from "@/lib/exerciseConstants";
