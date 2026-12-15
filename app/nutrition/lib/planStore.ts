import {
  Timestamp,
  addDoc,
  collection,
  deleteDoc,
  doc,
  serverTimestamp,
  setDoc,
  type QueryDocumentSnapshot,
} from "firebase/firestore";
import { db } from "@/lib/firebase/config";
import { Meal, MealItem, NutritionPlan, PlanDay, newId, planDays } from "./foods";
import { checkPlanLimits } from "./planLimits";
import { createLiveCollection, toIso, useLiveCollection, withoutUndefined, type Author, type LiveSnapshot } from "./liveCollection";

/**
 * nutritionPlans: the coach's plan templates. Staff-only: clients never read these; assigning a plan copies it into
 * userNutritionPlans (clientPlans.ts). Any coach can open and copy any template; only the author or an admin can
 * change or delete one (Firestore rules enforce it).
 */

export const UNTITLED_PLAN = "Untitled plan";

export interface StoredPlan extends NutritionPlan {
  id: string;
  createdAt: string;
  updatedAt: string;
  createdBy: string | null;
  createdByRole: string | null;
}

const copyMeal = (m: Meal): Meal => ({
  ...m,
  id: newId(),
  items: m.items.map((it) => ({ ...it, id: newId(), alternatives: it.alternatives?.map((a) => ({ ...a, id: newId() })) })),
});

const asArray = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);

/** The days of a stored plan, cleaned enough that the builder and totals never trip over a missing array. */
export function readDays(value: unknown): PlanDay[] {
  const days = asArray<Partial<PlanDay>>(value).map((d, i) => ({
    id: typeof d.id === "string" && d.id ? d.id : `day-${i + 1}`,
    name: typeof d.name === "string" ? d.name : "",
    weekdays: asArray<number>(d.weekdays).filter((w) => Number.isInteger(w) && w >= 0 && w <= 6),
    meals: asArray<Meal>(d.meals).map((m) => ({ ...m, items: asArray<MealItem>(m.items) })),
    goals: d.goals ?? undefined,
  }));
  return days.length ? days : [{ id: "day-1", name: "", weekdays: [0, 1, 2, 3, 4, 5, 6], meals: [] }];
}

function fromDoc(d: QueryDocumentSnapshot): StoredPlan {
  const data = d.data({ serverTimestamps: "estimate" });
  const days = readDays(data.days);
  return {
    id: d.id,
    name: typeof data.name === "string" && data.name ? data.name : UNTITLED_PLAN,
    days,
    // The first day type's meals and targets, for the plan list and anything else that reads these.
    meals: days[0].meals,
    goals: days[0].goals,
    notes: typeof data.notes === "string" ? data.notes : "",
    clientMessage: data.clientMessage ?? undefined,
    guidelines: asArray(data.guidelines),
    supplements: asArray(data.supplements),
    supplementsFromCoach: data.supplementsFromCoach === true,
    createdAt: toIso(data.createdAt),
    updatedAt: toIso(data.updatedAt),
    createdBy: typeof data.createdBy === "string" ? data.createdBy : null,
    createdByRole: typeof data.createdByRole === "string" ? data.createdByRole : null,
  };
}

export const planStore = createLiveCollection<StoredPlan>("nutritionPlans", fromDoc, (a, b) =>
  b.updatedAt.localeCompare(a.updatedAt)
);

export function usePlans(): LiveSnapshot<StoredPlan> {
  return useLiveCollection(planStore);
}

export function getPlan(id: string): StoredPlan | undefined {
  return planStore.getSnapshot().byId.get(id);
}

/** The plan's content as stored: day types carry the meals and targets (no top-level copies). */
export function planContent(plan: NutritionPlan) {
  return withoutUndefined({
    name: plan.name.trim() || UNTITLED_PLAN,
    days: planDays(plan),
    notes: plan.notes ?? "",
    clientMessage: plan.clientMessage,
    guidelines: plan.guidelines ?? [],
    supplements: plan.supplements ?? [],
    supplementsFromCoach: plan.supplementsFromCoach ?? false,
  });
}

/**
 * Creates a plan (no id, or an id that isn't stored yet) or replaces an existing one's content, keeping its author
 * and creation time. Throws PlanLimitError for a plan too big to store.
 */
export async function savePlan(plan: NutritionPlan & { id?: string }, author: Author): Promise<string> {
  const content = planContent(plan);
  checkPlanLimits(planDays(plan), content);
  const existing = plan.id ? getPlan(plan.id) : undefined;
  if (existing) {
    await setDoc(doc(db, "nutritionPlans", existing.id), {
      ...content,
      createdBy: existing.createdBy,
      createdByRole: existing.createdByRole,
      createdAt: Timestamp.fromDate(new Date(existing.createdAt)),
      updatedAt: serverTimestamp(),
    });
    return existing.id;
  }
  const fields = {
    ...content,
    createdBy: author.uid,
    createdByRole: author.role,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (plan.id) {
    await setDoc(doc(db, "nutritionPlans", plan.id), fields);
    return plan.id;
  }
  return (await addDoc(collection(db, "nutritionPlans"), fields)).id;
}

export async function deletePlan(id: string): Promise<void> {
  await deleteDoc(doc(db, "nutritionPlans", id));
}

/**
 * Puts a just-deleted plan back (Undo). It is recreated under its id; the rules only allow that for the author, so
 * an admin undoing a delete of someone else's plan gets an error.
 */
export async function restorePlan(plan: StoredPlan): Promise<void> {
  await setDoc(doc(db, "nutritionPlans", plan.id), {
    ...planContent(plan),
    createdBy: plan.createdBy,
    createdByRole: plan.createdByRole,
    createdAt: Timestamp.fromDate(new Date(plan.createdAt)),
    updatedAt: serverTimestamp(),
  });
}

/** A copy of any plan (also another coach's) in the caller's name, with fresh ids. */
export async function duplicatePlan(source: StoredPlan, copySuffix: string, author: Author): Promise<string> {
  return savePlan(
    {
      name: `${source.name} (${copySuffix})`,
      days: planDays(source).map((d) => ({ ...d, id: newId(), meals: d.meals.map(copyMeal) })),
      meals: [],
      notes: source.notes,
      clientMessage: source.clientMessage,
      guidelines: source.guidelines?.map((g) => ({ ...g, id: newId() })),
      supplements: source.supplements?.map((sup) => ({ ...sup, id: newId() })),
      supplementsFromCoach: source.supplementsFromCoach,
    },
    author
  );
}

export function formatUpdated(iso: string, locale: "en" | "af" = "en", justNow = "just now"): string {
  const diffSec = Math.round((new Date(iso).getTime() - Date.now()) / 1000);
  const rtf = new Intl.RelativeTimeFormat(locale === "af" ? "af" : "en", { numeric: "auto" });
  const units: [Intl.RelativeTimeFormatUnit, number][] = [
    ["year", 31536000],
    ["month", 2592000],
    ["week", 604800],
    ["day", 86400],
    ["hour", 3600],
    ["minute", 60],
  ];
  for (const [unit, seconds] of units) {
    if (Math.abs(diffSec) >= seconds) return rtf.format(Math.round(diffSec / seconds), unit);
  }
  return justNow;
}
