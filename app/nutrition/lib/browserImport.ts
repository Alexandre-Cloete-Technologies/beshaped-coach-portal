import { doc, getDoc, serverTimestamp, writeBatch, type DocumentReference } from "firebase/firestore";
import { db } from "@/lib/firebase/config";
import type { Food, Meal, NutritionPlan } from "./foods";
import { planDays } from "./foods";
import { planContent } from "./planStore";
import { defaultsFrom } from "./planDefaults";
import { MEAL_CATEGORIES } from "./savedMeals";
import { withoutUndefined, type Author } from "./liveCollection";

/**
 * Before nutrition moved to Firestore, plans, saved meals, custom foods and the default guidelines lived in the
 * coach's browser (localStorage). This finds them and copies them to Firestore once, in the coach's name, keeping
 * their ids so plans still point at the right foods and the import can't create duplicates when run again. The
 * browser copy is left in place as a backup.
 */

const KEYS = {
  plans: "beshaped:nutrition-plans",
  draft: "beshaped:nutrition-plan-draft",
  meals: "beshaped:saved-meals",
  foods: "beshaped:custom-foods",
  defaults: "beshaped:nutrition-defaults",
  done: "beshaped:nutrition-imported",
} as const;

interface LegacyFood extends Omit<Food, "source"> {
  custom?: boolean;
}

export interface BrowserData {
  plans: (NutritionPlan & { id: string })[];
  meals: (Meal & { category?: string })[];
  foods: LegacyFood[];
  defaults: { guidelines: { title: string; text: string }[]; message?: string } | null;
}

function readJson(key: string): unknown {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

const asArray = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
const validId = (id: unknown): id is string => typeof id === "string" && id.length > 0 && id.length <= 200 && !id.includes("/");

/** What the browser still holds from before, or null when there's nothing (or it was imported or dismissed). */
export function findBrowserData(): BrowserData | null {
  if (typeof window === "undefined") return null;
  try {
    if (localStorage.getItem(KEYS.done)) return null;
  } catch {
    return null;
  }
  const plans = asArray<NutritionPlan & { id: string }>(readJson(KEYS.plans)).filter((p) => validId(p?.id));
  const draft = readJson(KEYS.draft) as Partial<NutritionPlan> | null;
  if (draft && Array.isArray(draft.meals) && draft.meals.length > 0) {
    plans.push({ ...(draft as NutritionPlan), id: `browser-draft-${Date.now().toString(36)}`, name: draft.name || "" });
  }
  const meals = asArray<Meal & { category?: string }>(readJson(KEYS.meals)).filter((m) => validId(m?.id));
  const foods = asArray<LegacyFood>(readJson(KEYS.foods)).filter((f) => validId(f?.id) && f.per100g);
  const rawDefaults = readJson(KEYS.defaults) as BrowserData["defaults"];
  const defaults = rawDefaults && Array.isArray(rawDefaults.guidelines) ? rawDefaults : null;
  if (!plans.length && !meals.length && !foods.length && !defaults) return null;
  return { plans, meals, foods, defaults };
}

/** Don't offer the import again in this browser (the data itself stays). */
export function markBrowserDataHandled(outcome: "imported" | "dismissed", uid: string) {
  try {
    localStorage.setItem(KEYS.done, JSON.stringify({ outcome, uid, at: new Date().toISOString() }));
  } catch {
    // Storage unavailable: the banner may show again, which is harmless.
  }
}

export interface ImportResult {
  plans: number;
  meals: number;
  foods: number;
  defaults: boolean;
  /** Already in Firestore under the same id (imported before), left alone. */
  skipped: number;
}

async function exists(ref: DocumentReference): Promise<boolean> {
  try {
    return (await getDoc(ref)).exists();
  } catch {
    // Another coach's doc we can't read can't be ours: treat as taken.
    return true;
  }
}

/** Copies everything to Firestore in the author's name. Docs that already exist (same id) are skipped. */
export async function importBrowserData(data: BrowserData, author: Author, untitled: { plan: string; meal: string }): Promise<ImportResult> {
  const result: ImportResult = { plans: 0, meals: 0, foods: 0, defaults: false, skipped: 0 };
  const writes: { ref: DocumentReference; data: Record<string, unknown> }[] = [];
  const authorship = () => ({
    createdBy: author.uid,
    createdByRole: author.role,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  // Foods first: plans and meals point at their ids.
  for (const food of data.foods) {
    const ref = doc(db, "foodItems", food.id);
    if (await exists(ref)) {
      result.skipped++;
      continue;
    }
    writes.push({
      ref,
      data: {
        ...withoutUndefined({
          name: String(food.name ?? "").trim() || food.id,
          category: food.category ?? "Other",
          per100g: food.per100g,
          gramsPerPiece: food.gramsPerPiece,
          gramsPerCup: food.gramsPerCup,
          gramsPerMl: food.gramsPerMl,
        }),
        source: "coach",
        archived: food.archived === true,
        ...authorship(),
      },
    });
    result.foods++;
  }

  for (const meal of data.meals) {
    const ref = doc(db, "savedMeals", meal.id);
    if (await exists(ref)) {
      result.skipped++;
      continue;
    }
    writes.push({
      ref,
      data: {
        ...withoutUndefined({
          name: String(meal.name ?? "").trim() || untitled.meal,
          category: MEAL_CATEGORIES.includes(meal.category as never) ? meal.category : undefined,
          items: asArray(meal.items),
          timing: meal.timing,
          note: meal.note,
        }),
        ...authorship(),
      },
    });
    result.meals++;
  }

  for (const plan of data.plans) {
    const ref = doc(db, "nutritionPlans", plan.id);
    if (await exists(ref)) {
      result.skipped++;
      continue;
    }
    const content = planContent({ ...plan, name: String(plan.name ?? "").trim() || untitled.plan, days: planDays(plan) });
    writes.push({ ref, data: { ...content, ...authorship() } });
    result.plans++;
  }

  if (data.defaults) {
    const ref = doc(db, "coachSettings", author.uid);
    const current = await getDoc(ref);
    if (!current.get("nutritionDefaults")) {
      const guidelines = data.defaults.guidelines.map((g, i) => ({ id: String(i), title: g.title, text: g.text }));
      writes.push({ ref, data: { nutritionDefaults: defaultsFrom(guidelines, data.defaults.message), updatedAt: serverTimestamp() } });
      result.defaults = true;
    }
  }

  for (let i = 0; i < writes.length; i += 400) {
    const batch = writeBatch(db);
    for (const w of writes.slice(i, i + 400)) {
      if (w.ref.parent.id === "coachSettings") batch.set(w.ref, w.data, { merge: true });
      else batch.set(w.ref, w.data);
    }
    await batch.commit();
  }
  return result;
}
