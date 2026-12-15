import { foodStore } from "./foodItems";

export interface Macros {
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
}

export interface Food {
  id: string;
  name: string;
  /** Afrikaans name, where the food has one. */
  nameAf?: string;
  category: keyof {
    Grains: string;
    Vegetables: string;
    Protein: string;
    Dairy: string;
    Fruit: string;
    Fats: string;
    Other: string;
  };
  /** Values per 100 g (the system list is approximated from USDA FoodData Central). */
  per100g: Macros;
  /** Edible weight of one serving, such as one large egg. Enables a servings unit. */
  gramsPerPiece?: number;
  /** Grams in one US cup (240 ml) of this food. Liquids can omit this and use gramsPerMl. */
  gramsPerCup?: number;
  /** Grams per millilitre. Set only for liquids, which then offer an ml unit. */
  gramsPerMl?: number;
  /** "system": the shared list an admin seeds (beshaped-backend data/system-foods.json); "coach": added by a coach. */
  source: "system" | "coach";
  /** A deleted food: still found by plans that use it, hidden from the picker. */
  archived?: boolean;
  /** Auth uid of the coach who added it ("system" for the seeded list). */
  createdBy?: string;
  createdByRole?: string;
}

export type AmountMode = "grams" | "pieces" | "cups" | "ml" | "protein" | "carbs" | "fat";

export type UiLocale = "en" | "af";

export function foodName(food: Food, locale: UiLocale): string {
  return locale === "af" && food.nameAf ? food.nameAf : food.name;
}

/** One food at an amount. A range ("150-200 g") sets the max fields too. */
export interface FoodOption {
  id: string;
  foodId: string;
  /** Resolved food weight. Macros are always calculated from this. The low end of a range. */
  grams: number;
  /** High end of a range, in grams. Missing means a single amount. */
  gramsMax?: number;
  /** How `amount` should be read. Missing means grams, for plans saved before units existed. */
  amountMode?: AmountMode;
  /** The number the coach typed, in `amountMode` units. */
  amount?: number;
  /** High end of a typed range, in `amountMode` units. */
  amountMax?: number;
}

/**
 * One line of a meal: a food, plus the foods the client may have instead ("mince or beef or chicken").
 * Totals use the main food; each alternative shows its own numbers.
 */
export interface MealItem extends FoodOption {
  alternatives?: FoodOption[];
}

export interface Meal {
  id: string;
  name: string;
  items: MealItem[];
  /** When to eat it, e.g. "Within 1 h post-workout". */
  timing?: string;
  /** A note for the client, e.g. "Cook extra at dinner for tomorrow's lunch". */
  note?: string;
}

export interface MacroGoals {
  calories?: number;
  protein?: number;
  carbs?: number;
  fat?: number;
}

export const GOAL_TYPES = ["fat-loss", "muscle-gain", "maintain", "performance"] as const;
export type GoalType = (typeof GOAL_TYPES)[number];

/** A personal message and goal at the top of a client's plan. */
export interface ClientMessage {
  goalType?: GoalType;
  /** The goal in words, e.g. "Reach 92 kg". */
  goal?: string;
  message?: string;
}

/** A titled section of general advice: water, coffee and tea, treats, alcohol… */
export interface Guideline {
  id: string;
  title: string;
  text: string;
}

export interface Supplement {
  id: string;
  name: string;
  timing?: string;
  dose?: string;
  note?: string;
}

/**
 * A kind of day in a plan (training day, rest day, carb day…) with its own meals and targets, used on the
 * weekdays it's assigned to. Weekdays are 0 = Monday … 6 = Sunday; each weekday belongs to at most one day type.
 */
export interface PlanDay {
  id: string;
  /** Empty for a plan's only day before it's named; shown as "Every day". */
  name: string;
  weekdays: number[];
  meals: Meal[];
  goals?: MacroGoals;
}

export const ALL_WEEKDAYS = [0, 1, 2, 3, 4, 5, 6];

/** A plan's day types; a plan saved before day types existed is one day type covering every day. */
export function planDays(plan: NutritionPlan): PlanDay[] {
  if (plan.days?.length) return plan.days;
  return [{ id: "day-1", name: "", weekdays: ALL_WEEKDAYS, meals: plan.meals, goals: plan.goals }];
}

export interface NutritionPlan {
  name: string;
  /** Day types. When set, `meals` and `goals` repeat the first day type's, for anything that reads those. */
  days?: PlanDay[];
  meals: Meal[];
  notes?: string;
  goals?: MacroGoals;
  clientMessage?: ClientMessage;
  guidelines?: Guideline[];
  supplements?: Supplement[];
  /** Shows "Available from your coach" with the supplements. */
  supplementsFromCoach?: boolean;
}

/** A food by id, archived ones included (plans and meals that use them keep working). Undefined until foods load. */
export function getFood(id: string): Food | undefined {
  return foodStore.getSnapshot().byId.get(id);
}

/** Everything the food picker offers: the coach foods first, then the system list. Archived foods are left out. */
export function allFoods(): Food[] {
  return foodStore.getSnapshot().items.filter((f) => !f.archived);
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/** 1 US cup = 240 ml. Liquids without their own cup weight use this. */
const ML_PER_CUP = 240;

export function gramsInOneCup(food: Food): number {
  if (food.gramsPerCup && food.gramsPerCup > 0) return food.gramsPerCup;
  if (food.gramsPerMl && food.gramsPerMl > 0) return food.gramsPerMl * ML_PER_CUP;
  return 0;
}

export function amountModesFor(food: Food): AmountMode[] {
  // Cups only where the food has a cup weight (custom foods usually don't).
  const modes: AmountMode[] = gramsInOneCup(food) > 0 ? ["grams", "cups"] : ["grams"];
  if (food.gramsPerPiece) modes.push("pieces");
  if (food.gramsPerMl) modes.push("ml");
  if (food.per100g.protein > 0) modes.push("protein");
  if (food.per100g.carbs > 0) modes.push("carbs");
  if (food.per100g.fat > 0) modes.push("fat");
  return modes;
}

/** Food weight for a typed amount. 30 g of carbs from a food with 28.2 g carbs per 100 g is about 106 g of that food. */
export function gramsForAmount(food: Food, mode: AmountMode, amount: number): number {
  if (!Number.isFinite(amount) || amount <= 0) return 0;
  if (mode === "grams") return amount;
  if (mode === "pieces") return food.gramsPerPiece ? amount * food.gramsPerPiece : 0;
  if (mode === "cups") return amount * gramsInOneCup(food);
  if (mode === "ml") return food.gramsPerMl ? amount * food.gramsPerMl : 0;
  const per100 = food.per100g[mode];
  if (!per100) return 0;
  return (amount / per100) * 100;
}

/** Inverse of gramsForAmount, so switching units keeps the same food weight. */
export function amountForGrams(food: Food, mode: AmountMode, grams: number): number {
  if (!Number.isFinite(grams) || grams <= 0) return 0;
  if (mode === "grams") return grams;
  if (mode === "pieces") return food.gramsPerPiece ? grams / food.gramsPerPiece : 0;
  if (mode === "cups") {
    const perCup = gramsInOneCup(food);
    return perCup ? grams / perCup : 0;
  }
  if (mode === "ml") return food.gramsPerMl ? grams / food.gramsPerMl : 0;
  const per100 = food.per100g[mode];
  if (!per100) return 0;
  return (grams / 100) * per100;
}

export function itemMode(item: FoodOption): AmountMode {
  return item.amountMode ?? "grams";
}

export function itemAmount(item: FoodOption): number {
  return item.amount ?? item.grams;
}

/** The high end of a range, or null for a single amount. */
export function itemAmountMax(item: FoodOption): number | null {
  return item.amountMax != null && item.amountMax > itemAmount(item) ? item.amountMax : null;
}

/** "150" or "150-200": what a coach types. Null when it isn't a valid amount yet. */
export function parseAmountText(text: string): { amount: number; amountMax?: number } | null {
  const cleaned = text.replace(",", ".").replace(/\s+/g, "");
  if (cleaned === "") return { amount: 0 };
  const m = /^(\d*\.?\d+)(?:[-–](\d*\.?\d+))?$/.exec(cleaned);
  if (!m) return null;
  const amount = Number(m[1]);
  const max = m[2] != null ? Number(m[2]) : undefined;
  if (max != null && max > amount) return { amount, amountMax: max };
  return { amount };
}

export function roundedAmount(n: number): number {
  return round1(n);
}

export const EMPTY_MACROS: Macros = { calories: 0, protein: 0, carbs: 0, fat: 0 };

function macrosForGrams(foodId: string, grams: number): Macros {
  const food = getFood(foodId);
  if (!food || !Number.isFinite(grams) || grams <= 0) return EMPTY_MACROS;
  const factor = grams / 100;
  return {
    calories: food.per100g.calories * factor,
    protein: food.per100g.protein * factor,
    carbs: food.per100g.carbs * factor,
    fat: food.per100g.fat * factor,
  };
}

/** Low and high end of one food at its amount (the same for a single amount). */
export function macroRangeForOption(option: FoodOption): { min: Macros; max: Macros } {
  const min = macrosForGrams(option.foodId, option.grams);
  const max = option.gramsMax != null && option.gramsMax > option.grams ? macrosForGrams(option.foodId, option.gramsMax) : min;
  return { min, max };
}

/** A meal line's numbers: its main food, at the middle of a range. Totals everywhere add these up. */
export function macrosForItem(item: FoodOption): Macros {
  const { min, max } = macroRangeForOption(item);
  return {
    calories: (min.calories + max.calories) / 2,
    protein: (min.protein + max.protein) / 2,
    carbs: (min.carbs + max.carbs) / 2,
    fat: (min.fat + max.fat) / 2,
  };
}

/** Low and high end of a meal, or of several meals: differs from the total only when amounts are ranges. */
export function macroRangeForMeals(meals: Meal[]): { min: Macros; max: Macros } {
  const ranges = meals.flatMap((m) => m.items.map(macroRangeForOption));
  return { min: sumMacros(ranges.map((r) => r.min)), max: sumMacros(ranges.map((r) => r.max)) };
}

export function sumMacros(list: Macros[]): Macros {
  return list.reduce(
    (acc, m) => ({
      calories: acc.calories + m.calories,
      protein: acc.protein + m.protein,
      carbs: acc.carbs + m.carbs,
      fat: acc.fat + m.fat,
    }),
    EMPTY_MACROS
  );
}

export function macrosForMeal(meal: Meal): Macros {
  return sumMacros(meal.items.map(macrosForItem));
}

const intlLocale = (locale: UiLocale) => (locale === "af" ? "af-ZA" : "en-US");

export const formatKcal = (n: number, locale: UiLocale = "en") =>
  Math.round(n).toLocaleString(intlLocale(locale));
export const formatGrams = (n: number, locale: UiLocale = "en") =>
  (Math.round(n * 10) / 10).toLocaleString(intlLocale(locale));

export const MACRO_META = [
  { key: "protein", label: "Protein", kcalPerGram: 4, barClass: "bg-sky-500", dotClass: "bg-sky-500", fillClass: "fill-sky-500" },
  { key: "carbs", label: "Carbs", kcalPerGram: 4, barClass: "bg-amber-500", dotClass: "bg-amber-500", fillClass: "fill-amber-500" },
  { key: "fat", label: "Fat", kcalPerGram: 9, barClass: "bg-rose-500", dotClass: "bg-rose-500", fillClass: "fill-rose-500" },
] as const;

export type MacroKey = (typeof MACRO_META)[number]["key"];

export interface MacroGoalShare {
  key: MacroKey;
  grams: number;
  kcal: number;
  kcalPerGram: number;
}

/** Calorie cost of each macro goal the coach has set. Protein and carbs are 4 kcal/g, fat is 9. */
export function macroGoalShares(goals?: MacroGoals): MacroGoalShare[] {
  if (!goals) return [];
  return MACRO_META.flatMap((meta) => {
    const grams = goals[meta.key];
    if (grams == null || !(grams > 0)) return [];
    return [{ key: meta.key, grams, kcal: grams * meta.kcalPerGram, kcalPerGram: meta.kcalPerGram }];
  });
}

/** A macro goal counts as chosen even at 0 g, so it is no longer "left to spend". */
export function macroGoalIsSet(goals: MacroGoals | undefined, key: MacroKey): boolean {
  const grams = goals?.[key];
  return grams != null && Number.isFinite(grams) && grams >= 0;
}

/** Macros that supply at least a quarter of the food's calories. A food can match more than one. */
export function foodMacroTags(food: Food): MacroKey[] {
  const shares: Record<MacroKey, number> = {
    protein: food.per100g.protein * 4,
    carbs: food.per100g.carbs * 4,
    fat: food.per100g.fat * 9,
  };
  const total = shares.protein + shares.carbs + shares.fat;
  if (total <= 0) return [];
  return MACRO_META.map((m) => m.key).filter((key) => shares[key] / total >= 0.25);
}

export function newId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2);
}
