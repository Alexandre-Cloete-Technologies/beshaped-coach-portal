"use client";

import { FirebaseError } from "firebase/app";
import { useMessages } from "@/lib/i18n/LocaleProvider";
import { getFood } from "./foods";
import { MissingFoodError } from "./clientPlans";
import { MAX_ITEMS_PER_MEAL, MAX_OPTIONS_PER_ITEM, PlanLimitError } from "./planLimits";

/**
 * A message the coach can act on for an error from saving or assigning a plan (or a meal); `fallback` (default: the
 * assign error) for anything else.
 */
export function useAssignErrorMessage(): (error: unknown, fallback?: string) => string {
  const copy = useMessages().nutritionData;
  return (error: unknown, fallback?: string) => {
    if (error instanceof PlanLimitError) {
      const p = error.problem;
      if (p.kind === "items") return copy.tooManyItems(p.mealName || copy.aMeal, MAX_ITEMS_PER_MEAL);
      if (p.kind === "options") return copy.tooManyOptions(p.mealName || copy.aMeal, MAX_OPTIONS_PER_ITEM);
      return copy.planTooLarge;
    }
    if (error instanceof MissingFoodError) return copy.missingFood(getFood(error.foodId)?.name ?? error.foodId);
    if (error instanceof FirebaseError && error.code === "permission-denied") return copy.notAllowed;
    return fallback ?? copy.assignFailed;
  };
}
