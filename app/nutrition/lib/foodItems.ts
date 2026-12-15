import { addDoc, collection, doc, serverTimestamp, updateDoc, type QueryDocumentSnapshot } from "firebase/firestore";
import { db } from "@/lib/firebase/config";
import type { Food } from "./foods";
import { createLiveCollection, useLiveCollection, withoutUndefined, type Author, type LiveSnapshot } from "./liveCollection";

/**
 * foodItems: every food in the system. "system" foods are the shared list an admin seeds
 * (beshaped-backend `npm run seed:foods`, ids like "oats"); "coach" foods are added here. Foods are never deleted,
 * only archived, so plans and meals that use one keep their numbers. Only the author or an admin edits a coach
 * food; only admins edit system foods (Firestore rules enforce both).
 */

const CATEGORY_ORDER: Food["category"][] = ["Grains", "Vegetables", "Protein", "Dairy", "Fruit", "Fats", "Other"];

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const optionalPositive = (v: unknown) => (typeof v === "number" && v > 0 ? v : undefined);

function fromDoc(d: QueryDocumentSnapshot): Food {
  const data = d.data({ serverTimestamps: "estimate" });
  const per100g = data.per100g ?? {};
  return {
    id: d.id,
    name: typeof data.name === "string" && data.name ? data.name : d.id,
    nameAf: typeof data.nameAf === "string" && data.nameAf ? data.nameAf : undefined,
    category: CATEGORY_ORDER.includes(data.category) ? data.category : "Other",
    per100g: { calories: num(per100g.calories), protein: num(per100g.protein), carbs: num(per100g.carbs), fat: num(per100g.fat) },
    gramsPerPiece: optionalPositive(data.gramsPerPiece),
    gramsPerCup: optionalPositive(data.gramsPerCup),
    gramsPerMl: optionalPositive(data.gramsPerMl),
    source: data.source === "system" ? "system" : "coach",
    archived: data.archived === true,
    createdBy: typeof data.createdBy === "string" ? data.createdBy : undefined,
    createdByRole: typeof data.createdByRole === "string" ? data.createdByRole : undefined,
  };
}

/** Coach foods first (by name), then the system list by category, as the picker has always shown them. */
function compareFoods(a: Food, b: Food): number {
  if (a.source !== b.source) return a.source === "coach" ? -1 : 1;
  if (a.source === "system" && a.category !== b.category) {
    return CATEGORY_ORDER.indexOf(a.category) - CATEGORY_ORDER.indexOf(b.category);
  }
  return a.name.localeCompare(b.name);
}

export const foodStore = createLiveCollection<Food>("foodItems", fromDoc, compareFoods);

export function useFoods(): LiveSnapshot<Food> {
  return useLiveCollection(foodStore);
}

/** Whether this coach may edit or archive the food: system foods are admin-only; coach foods the author or admin. */
export function canEditFood(food: Food, author: Author): boolean {
  if (author.role === "admin") return true;
  return food.source === "coach" && !!food.createdBy && food.createdBy === author.uid;
}

export interface FoodInput {
  name: string;
  category: Food["category"];
  per100g: Food["per100g"];
  gramsPerPiece?: number;
}

/** Adds a food: a coach food, or a system food when an admin adds it (the shared list admins look after). */
export async function addFood(input: FoodInput, author: Author): Promise<Food> {
  const source: Food["source"] = author.role === "admin" ? "system" : "coach";
  const fields = withoutUndefined({
    name: input.name.trim(),
    category: input.category,
    per100g: input.per100g,
    gramsPerPiece: input.gramsPerPiece,
  });
  const ref = await addDoc(collection(db, "foodItems"), {
    ...fields,
    source,
    archived: false,
    createdBy: author.uid,
    createdByRole: author.role,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return { id: ref.id, ...fields, nameAf: undefined, source, archived: false, createdBy: author.uid, createdByRole: author.role };
}

/** Edits a food's values. Leaving out the serving weight removes it. */
export async function updateFood(id: string, input: FoodInput): Promise<void> {
  await updateDoc(doc(db, "foodItems", id), {
    name: input.name.trim(),
    category: input.category,
    per100g: input.per100g,
    gramsPerPiece: input.gramsPerPiece ?? null,
    updatedAt: serverTimestamp(),
  });
}

export async function setFoodArchived(id: string, archived: boolean): Promise<void> {
  await updateDoc(doc(db, "foodItems", id), { archived, updatedAt: serverTimestamp() });
}
