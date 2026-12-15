import {
  Timestamp,
  addDoc,
  collection,
  deleteDoc,
  doc,
  serverTimestamp,
  setDoc,
  writeBatch,
  type QueryDocumentSnapshot,
} from "firebase/firestore";
import { db } from "@/lib/firebase/config";
import { Meal, MealItem, newId } from "./foods";
import { MAX_ITEMS_PER_MEAL, MAX_OPTIONS_PER_ITEM, PlanLimitError } from "./planLimits";
import { createLiveCollection, toIso, useLiveCollection, withoutUndefined, type Author, type LiveSnapshot } from "./liveCollection";

/**
 * savedMeals: the coach's meal library. Staff-only. Any coach can use any meal in a plan (it is copied in); only the
 * author or an admin can change or delete it (Firestore rules enforce it).
 */

export const MEAL_CATEGORIES = ["breakfast", "lunch", "dinner", "snack"] as const;
export type MealCategory = (typeof MEAL_CATEGORIES)[number];

export interface SavedMeal extends Meal {
  category?: MealCategory;
  createdAt: string;
  updatedAt: string;
  createdBy: string | null;
  createdByRole: string | null;
}

const grams = (id: string, foodId: string, g: number): MealItem => ({ id, foodId, grams: g, amountMode: "grams", amount: g });
const pieces = (id: string, foodId: string, count: number, gramsPerPiece: number): MealItem => ({
  id,
  foodId,
  grams: count * gramsPerPiece,
  amountMode: "pieces",
  amount: count,
});

/** Starter meals a coach can add to an empty library in one click (they are then the coach's own). */
export const STARTER_MEALS: (Meal & { category: MealCategory })[] = [
  {
    id: "seed-oats-eggs",
    name: "Oats & eggs",
    category: "breakfast",
    items: [grams("seed-oats-eggs-1", "oats", 100), pieces("seed-oats-eggs-2", "whole-egg", 2, 50)],
  },
  {
    id: "seed-yogurt-bowl",
    name: "Greek yogurt bowl",
    category: "breakfast",
    items: [
      grams("seed-yogurt-bowl-1", "greek-yogurt", 200),
      grams("seed-yogurt-bowl-2", "blueberries", 80),
      grams("seed-yogurt-bowl-3", "honey", 10),
    ],
  },
  {
    id: "seed-chicken-rice",
    name: "Chicken, rice & broccoli",
    category: "lunch",
    items: [
      grams("seed-chicken-rice-1", "chicken-breast", 150),
      grams("seed-chicken-rice-2", "white-rice", 200),
      grams("seed-chicken-rice-3", "broccoli", 100),
    ],
  },
  {
    id: "seed-tuna-potato",
    name: "Tuna & sweet potato",
    category: "lunch",
    items: [
      grams("seed-tuna-potato-1", "tuna", 120),
      grams("seed-tuna-potato-2", "sweet-potato", 200),
      grams("seed-tuna-potato-3", "spinach", 50),
    ],
  },
  {
    id: "seed-salmon-rice",
    name: "Salmon & basmati",
    category: "dinner",
    items: [
      grams("seed-salmon-rice-1", "salmon", 150),
      grams("seed-salmon-rice-2", "basmati", 180),
      grams("seed-salmon-rice-3", "broccoli", 100),
    ],
  },
  {
    id: "seed-mince-pap",
    name: "Mince & pap",
    category: "dinner",
    items: [
      grams("seed-mince-pap-1", "mince", 150),
      grams("seed-mince-pap-2", "maize-meal", 250),
      grams("seed-mince-pap-3", "spinach", 80),
    ],
  },
  {
    id: "seed-biltong-snack",
    name: "Biltong & apple",
    category: "snack",
    items: [grams("seed-biltong-snack-1", "biltong", 40), pieces("seed-biltong-snack-2", "apple", 1, 182)],
  },
  {
    id: "seed-protein-shake",
    name: "Protein shake",
    category: "snack",
    items: [
      grams("seed-protein-shake-1", "whey", 30),
      grams("seed-protein-shake-2", "milk", 250),
      pieces("seed-protein-shake-3", "banana", 1, 118),
    ],
  },
];

const asArray = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);

function fromDoc(d: QueryDocumentSnapshot): SavedMeal {
  const data = d.data({ serverTimestamps: "estimate" });
  return {
    id: d.id,
    name: typeof data.name === "string" ? data.name : "",
    category: MEAL_CATEGORIES.includes(data.category) ? data.category : undefined,
    items: asArray<MealItem>(data.items),
    timing: typeof data.timing === "string" ? data.timing : undefined,
    note: typeof data.note === "string" ? data.note : undefined,
    createdAt: toIso(data.createdAt),
    updatedAt: toIso(data.updatedAt),
    createdBy: typeof data.createdBy === "string" ? data.createdBy : null,
    createdByRole: typeof data.createdByRole === "string" ? data.createdByRole : null,
  };
}

export const mealStore = createLiveCollection<SavedMeal>("savedMeals", fromDoc, (a, b) =>
  b.updatedAt.localeCompare(a.updatedAt)
);

export function useSavedMeals(): LiveSnapshot<SavedMeal> {
  return useLiveCollection(mealStore);
}

export function getSavedMeal(id: string): SavedMeal | undefined {
  return mealStore.getSnapshot().byId.get(id);
}

function mealContent(meal: Meal & { category?: MealCategory }, untitled: string) {
  if (meal.items.length > MAX_ITEMS_PER_MEAL) {
    throw new PlanLimitError({ kind: "items", mealName: meal.name, count: meal.items.length });
  }
  for (const item of meal.items) {
    const options = 1 + (item.alternatives?.length ?? 0);
    if (options > MAX_OPTIONS_PER_ITEM) throw new PlanLimitError({ kind: "options", mealName: meal.name, count: options });
  }
  return withoutUndefined({
    name: meal.name.trim() || untitled,
    category: meal.category,
    items: meal.items,
    timing: meal.timing?.trim() || undefined,
    note: meal.note?.trim() || undefined,
  });
}

/** Creates the meal (when its id isn't stored yet) or replaces an existing one's content, keeping its author. */
export async function saveSavedMeal(meal: Meal & { category?: MealCategory }, untitled: string, author: Author): Promise<string> {
  const content = mealContent(meal, untitled);
  const existing = meal.id ? getSavedMeal(meal.id) : undefined;
  if (existing) {
    await setDoc(doc(db, "savedMeals", existing.id), {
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
  if (meal.id) {
    await setDoc(doc(db, "savedMeals", meal.id), fields);
    return meal.id;
  }
  return (await addDoc(collection(db, "savedMeals"), fields)).id;
}

export async function deleteSavedMeal(id: string): Promise<void> {
  await deleteDoc(doc(db, "savedMeals", id));
}

/** Puts a just-deleted meal back (Undo); only works for its author (see restorePlan). */
export async function restoreSavedMeal(meal: SavedMeal): Promise<void> {
  await setDoc(doc(db, "savedMeals", meal.id), {
    ...mealContent(meal, meal.name),
    createdBy: meal.createdBy,
    createdByRole: meal.createdByRole,
    createdAt: Timestamp.fromDate(new Date(meal.createdAt)),
    updatedAt: serverTimestamp(),
  });
}

/** A copy of any meal (also another coach's) in the caller's name. */
export async function duplicateSavedMeal(source: SavedMeal, copySuffix: string, untitled: string, author: Author): Promise<string> {
  return saveSavedMeal({ ...copyOfMeal(source), name: `${source.name} (${copySuffix})`, category: source.category }, untitled, author);
}

/** Adds the starter meals to the library in the caller's name, in one write. */
export async function addStarterMeals(author: Author): Promise<void> {
  const batch = writeBatch(db);
  for (const meal of STARTER_MEALS) {
    batch.set(doc(collection(db, "savedMeals")), {
      ...mealContent({ ...copyOfMeal(meal), category: meal.category }, meal.name),
      createdBy: author.uid,
      createdByRole: author.role,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }
  await batch.commit();
}

/** A detached copy with fresh ids, so a plan's meal and the library meal can change independently. */
export function copyOfMeal(meal: Meal): Meal {
  return {
    id: newId(),
    name: meal.name,
    timing: meal.timing,
    note: meal.note,
    items: meal.items.map((it) => ({
      ...it,
      id: newId(),
      alternatives: it.alternatives?.map((alt) => ({ ...alt, id: newId() })),
    })),
  };
}

const CATEGORY_WORDS: Record<MealCategory, string[]> = {
  breakfast: ["breakfast", "ontbyt"],
  lunch: ["lunch", "middagete"],
  dinner: ["dinner", "supper", "aandete"],
  snack: ["snack", "peuselhappie"],
};

/** Best guess from a meal's name when it is saved from a plan, e.g. "Post-workout snack" is a snack. */
export function guessCategory(name: string): MealCategory | undefined {
  const lower = name.toLowerCase();
  return MEAL_CATEGORIES.find((c) => CATEGORY_WORDS[c].some((word) => lower.includes(word)));
}
