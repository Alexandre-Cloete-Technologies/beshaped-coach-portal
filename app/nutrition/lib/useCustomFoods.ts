"use client";

import { useSyncExternalStore } from "react";
import { getCustomFoodsSnapshot, subscribeCustomFoods, type CustomFood } from "./customFoods";

const EMPTY: CustomFood[] = [];

/** The coach's custom foods (archived included), re-rendering when one is added, edited or deleted. */
export function useCustomFoods(): CustomFood[] {
  return useSyncExternalStore(subscribeCustomFoods, getCustomFoodsSnapshot, () => EMPTY);
}
