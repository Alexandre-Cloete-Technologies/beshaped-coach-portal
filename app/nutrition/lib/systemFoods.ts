import { collection, doc, runTransaction, serverTimestamp } from "firebase/firestore";
import { db } from "@/lib/firebase/config";
import type { Food } from "./foods";
import type { Author } from "./liveCollection";
import list from "./systemFoods.json";

/**
 * The built-in food list, loaded into foodItems by an admin from the Foods tab. A copy of beshaped-backend
 * `data/system-foods.json` (its `npm run seed:foods` does the same from a terminal): change both together. The ids
 * are the doc ids and must stay stable.
 */
type SystemFood = Pick<Food, "id" | "name" | "category" | "per100g"> &
  Partial<Pick<Food, "nameAf" | "gramsPerPiece" | "gramsPerCup" | "gramsPerMl">>;

const SYSTEM_FOODS = list as SystemFood[];

/** How many foods of the built-in list aren't in foodItems yet (archived ones count as loaded). */
export function countMissingSystemFoods(foods: Food[]): number {
  const ids = new Set(foods.map((f) => f.id));
  return SYSTEM_FOODS.filter((f) => !ids.has(f.id)).length;
}

/**
 * Creates the foods that are missing and leaves every existing doc alone. A transaction, so a food added in the
 * meantime is never overwritten. Admins only (Firestore rules: only an admin creates "system" foods).
 * Returns how many were added.
 */
export async function loadSystemFoods(author: Author): Promise<number> {
  return runTransaction(db, async (tx) => {
    const entries = SYSTEM_FOODS.map((food) => ({ food, ref: doc(collection(db, "foodItems"), food.id) }));
    const snaps = await Promise.all(entries.map(({ ref }) => tx.get(ref)));
    const missing = entries.filter((_, i) => !snaps[i].exists());
    for (const { food, ref } of missing) {
      tx.set(ref, {
        // Same fields as the backend's seed script, which compares them: unset ones are null.
        name: food.name,
        nameAf: food.nameAf ?? null,
        category: food.category,
        per100g: food.per100g,
        gramsPerPiece: food.gramsPerPiece ?? null,
        gramsPerCup: food.gramsPerCup ?? null,
        gramsPerMl: food.gramsPerMl ?? null,
        source: "system",
        archived: false,
        createdBy: author.uid,
        createdByRole: author.role,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return missing.length;
  });
}
