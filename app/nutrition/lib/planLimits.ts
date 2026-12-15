import type { PlanDay } from "./foods";

/**
 * Size limits that keep a plan well under Firestore's 1 MiB per document, also once it is copied to a client with
 * names and macros added (clientPlans.ts). A realistic plan is about 80 KB; these only stop the extreme ones.
 */
export const MAX_ITEMS_PER_MEAL = 25;
/** A food plus its alternatives. */
export const MAX_OPTIONS_PER_ITEM = 5;
/** Warn (refuse to save) above this many bytes of stored JSON. */
export const MAX_PLAN_BYTES = 700_000;

export type PlanLimitProblem =
  | { kind: "items"; mealName: string; count: number }
  | { kind: "options"; mealName: string; count: number }
  | { kind: "size"; bytes: number };

export class PlanLimitError extends Error {
  constructor(public problem: PlanLimitProblem) {
    super(`Plan is over a size limit: ${JSON.stringify(problem)}`);
    this.name = "PlanLimitError";
  }
}

/** The first limit the plan breaks, or null. `stored` is what will be written (its JSON size is checked). */
export function findPlanLimitProblem(days: PlanDay[], stored?: unknown): PlanLimitProblem | null {
  for (const day of days) {
    for (const meal of day.meals) {
      if (meal.items.length > MAX_ITEMS_PER_MEAL) return { kind: "items", mealName: meal.name, count: meal.items.length };
      for (const item of meal.items) {
        const options = 1 + (item.alternatives?.length ?? 0);
        if (options > MAX_OPTIONS_PER_ITEM) return { kind: "options", mealName: meal.name, count: options };
      }
    }
  }
  if (stored !== undefined) {
    const bytes = new TextEncoder().encode(JSON.stringify(stored)).length;
    if (bytes > MAX_PLAN_BYTES) return { kind: "size", bytes };
  }
  return null;
}

export function checkPlanLimits(days: PlanDay[], stored?: unknown): void {
  const problem = findPlanLimitProblem(days, stored);
  if (problem) throw new PlanLimitError(problem);
}
