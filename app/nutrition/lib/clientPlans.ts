import {
  collection,
  doc,
  getDoc,
  getDocs,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
  type DocumentSnapshot,
} from "firebase/firestore";
import { db } from "@/lib/firebase/config";
import {
  type AmountMode,
  type ClientMessage,
  type FoodOption,
  type Guideline,
  type Macros,
  type MacroGoals,
  type Meal,
  type MealItem,
  type NutritionPlan,
  type PlanDay,
  type Supplement,
  getFood,
  macroRangeForOption,
  macrosForItem,
  planDays,
} from "./foods";
import { checkPlanLimits } from "./planLimits";
import { UNTITLED_PLAN } from "./planStore";
import { guessCategory, type MealCategory } from "./savedMeals";
import { toIso, withoutUndefined, type Author } from "./liveCollection";

/**
 * userNutritionPlans: a client's own copy of a plan, the doc the mobile app reads. Each food carries its name and
 * worked-out macros, so the app never needs the food list. At most one plan per client is "active"; assigning a new
 * one archives the others in the same write. Only the client's coach (users.assignedCoachId) or an admin writes
 * these (Firestore rules). Editing a template never changes a client's copy.
 *
 * Ids are the contract with the app's daily ticks (nutritionDayLogs.eaten: entry id -> option id): an entry's id is
 * the plan item's id and its options' ids are the item's and its alternatives' ids, so they survive edits.
 */

export const CLIENT_PLANS = "userNutritionPlans";

const round1 = (n: number) => Math.round(n * 10) / 10;
const roundMacros = (m: Macros): Macros => ({
  calories: round1(m.calories),
  protein: round1(m.protein),
  carbs: round1(m.carbs),
  fat: round1(m.fat),
});

export interface ClientPlanOption {
  id: string;
  foodId: string;
  name: string;
  nameAf?: string;
  grams: number;
  gramsMax?: number;
  amountMode: AmountMode;
  amount: number;
  amountMax?: number;
  /** For this amount; the middle of a range, the number totals use (as in the portal). */
  macros: Macros;
  /** Only for a range ("150-200 g"): its low and high end. */
  macrosRange?: { min: Macros; max: Macros };
}

export interface ClientPlanEntry {
  id: string;
  /** One option: a fixed food. Two or more: the client picks one. */
  options: ClientPlanOption[];
}

export interface ClientPlanMeal {
  id: string;
  name: string;
  timing?: string;
  note?: string;
  /** Which nutritionLogs.meal a photo of this meal is saved under. */
  logMeal: MealCategory;
  entries: ClientPlanEntry[];
}

export interface ClientPlanDay {
  id: string;
  name: string;
  /** 0 = Monday … 6 = Sunday. */
  weekdays: number[];
  goals?: MacroGoals;
  meals: ClientPlanMeal[];
}

/** What a client sees: no coach-only notes. */
export interface ClientPlanContent {
  name: string;
  clientMessage?: ClientMessage;
  guidelines: Guideline[];
  supplements: Supplement[];
  supplementsFromCoach: boolean;
  days: ClientPlanDay[];
}

export interface ClientPlan extends ClientPlanContent {
  id: string;
  userId: string;
  sourcePlanId: string | null;
  status: "active" | "archived";
  assignedBy: string | null;
  assignedAt: string;
  updatedAt: string;
}

export class MissingFoodError extends Error {
  constructor(public foodId: string) {
    super(`Food ${foodId} is not in foodItems`);
    this.name = "MissingFoodError";
  }
}

function resolveOption(option: FoodOption): ClientPlanOption {
  const food = getFood(option.foodId);
  if (!food) throw new MissingFoodError(option.foodId);
  const isRange = option.gramsMax != null && option.gramsMax > option.grams;
  const range = macroRangeForOption(option);
  return withoutUndefined({
    id: option.id,
    foodId: option.foodId,
    name: food.name,
    nameAf: food.nameAf,
    grams: round1(option.grams),
    gramsMax: isRange ? round1(option.gramsMax as number) : undefined,
    amountMode: option.amountMode ?? "grams",
    amount: option.amount ?? option.grams,
    amountMax: isRange && option.amountMax != null ? option.amountMax : undefined,
    macros: roundMacros(macrosForItem(option)),
    macrosRange: isRange ? { min: roundMacros(range.min), max: roundMacros(range.max) } : undefined,
  });
}

/** Which nutritionLogs.meal a plan meal is: from its name, else by position (first breakfast, last dinner). */
export function logMealFor(meal: Meal, index: number, count: number): MealCategory {
  const guessed = guessCategory(meal.name);
  if (guessed) return guessed;
  if (index === 0) return "breakfast";
  if (count > 1 && index === count - 1) return "dinner";
  if (count >= 3 && index === Math.floor((count - 1) / 2)) return "lunch";
  return "snack";
}

/**
 * A plan as the client gets it: names and macros filled in from foodItems (which must be loaded). Items with no
 * food amount are left out. Throws MissingFoodError or PlanLimitError.
 */
export function resolvePlan(plan: NutritionPlan): ClientPlanContent {
  const days = planDays(plan);
  checkPlanLimits(days);
  const content: ClientPlanContent = withoutUndefined({
    name: plan.name.trim() || UNTITLED_PLAN,
    clientMessage: plan.clientMessage,
    guidelines: (plan.guidelines ?? []).filter((g) => g.title.trim() || g.text.trim()),
    supplements: (plan.supplements ?? []).filter((s) => s.name.trim()),
    supplementsFromCoach: plan.supplementsFromCoach ?? false,
    days: days.map((day) => ({
      id: day.id,
      name: day.name,
      weekdays: day.weekdays,
      goals: day.goals,
      meals: day.meals.map((meal, i) => ({
        id: meal.id,
        name: meal.name,
        timing: meal.timing?.trim() || undefined,
        note: meal.note?.trim() || undefined,
        logMeal: logMealFor(meal, i, day.meals.length),
        entries: meal.items
          .filter((item) => item.grams > 0)
          .map((item) => ({
            id: item.id,
            options: [item, ...(item.alternatives ?? []).filter((a) => a.grams > 0)].map(resolveOption),
          })),
      })),
    })),
  });
  checkPlanLimits(days, content);
  return content;
}

/** Back to the builder's shape, to edit a client's copy (ids kept, so the client's ticks stay matched). */
export function planFromClientPlan(plan: ClientPlanContent): NutritionPlan {
  const days: PlanDay[] = plan.days.map((day) => ({
    id: day.id,
    name: day.name,
    weekdays: day.weekdays,
    goals: day.goals,
    meals: day.meals.map(
      (meal): Meal => ({
        id: meal.id,
        name: meal.name,
        timing: meal.timing,
        note: meal.note,
        items: meal.entries
          .filter((e) => e.options.length > 0)
          .map((entry): MealItem => {
            const [main, ...alternatives] = entry.options.map(
              (o): FoodOption => ({
                id: o.id,
                foodId: o.foodId,
                grams: o.grams,
                gramsMax: o.gramsMax,
                amountMode: o.amountMode,
                amount: o.amount,
                amountMax: o.amountMax,
              })
            );
            return { ...main, id: entry.id, alternatives: alternatives.length ? alternatives : undefined };
          }),
      })
    ),
  }));
  return {
    name: plan.name,
    days,
    meals: days[0]?.meals ?? [],
    goals: days[0]?.goals,
    clientMessage: plan.clientMessage,
    guidelines: plan.guidelines,
    supplements: plan.supplements,
    supplementsFromCoach: plan.supplementsFromCoach,
  };
}

const asArray = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);

export function clientPlanFromDoc(d: DocumentSnapshot): ClientPlan | null {
  if (!d.exists()) return null;
  const data = d.data({ serverTimestamps: "estimate" });
  return {
    id: d.id,
    userId: String(data.userId ?? ""),
    sourcePlanId: typeof data.sourcePlanId === "string" ? data.sourcePlanId : null,
    status: data.status === "active" ? "active" : "archived",
    name: typeof data.name === "string" ? data.name : UNTITLED_PLAN,
    clientMessage: data.clientMessage ?? undefined,
    guidelines: asArray(data.guidelines),
    supplements: asArray(data.supplements),
    supplementsFromCoach: data.supplementsFromCoach === true,
    days: asArray<ClientPlanDay>(data.days).map((day, i) => ({
      ...day,
      id: day.id || `day-${i + 1}`,
      weekdays: asArray<number>(day.weekdays),
      meals: asArray<ClientPlanMeal>(day.meals).map((m) => ({ ...m, entries: asArray<ClientPlanEntry>(m.entries) })),
    })),
    assignedBy: typeof data.assignedBy === "string" ? data.assignedBy : null,
    assignedAt: toIso(data.assignedAt),
    updatedAt: toIso(data.updatedAt),
  };
}

export async function getClientPlan(id: string): Promise<ClientPlan | null> {
  return clientPlanFromDoc(await getDoc(doc(db, CLIENT_PLANS, id)));
}

/** All of a client's plans, newest first (index: userId + assignedAt desc). */
export async function fetchClientPlans(userId: string): Promise<ClientPlan[]> {
  const snap = await getDocs(
    query(collection(db, CLIENT_PLANS), where("userId", "==", userId), orderBy("assignedAt", "desc"))
  );
  return snap.docs.map((d) => clientPlanFromDoc(d)).filter((p): p is ClientPlan => p !== null);
}

/**
 * Gives the client this plan: writes their copy as the active plan and archives any plan that was active, in one
 * batch. Returns the new doc's id.
 */
export async function assignPlan(args: {
  plan: NutritionPlan;
  sourcePlanId: string | null;
  userId: string;
  author: Author;
}): Promise<string> {
  const content = resolvePlan(args.plan);
  const active = await getDocs(
    query(collection(db, CLIENT_PLANS), where("userId", "==", args.userId), where("status", "==", "active"))
  );
  const batch = writeBatch(db);
  for (const d of active.docs) {
    batch.update(d.ref, { status: "archived", archivedAt: serverTimestamp(), updatedAt: serverTimestamp() });
  }
  const ref = doc(collection(db, CLIENT_PLANS));
  batch.set(ref, {
    ...content,
    userId: args.userId,
    sourcePlanId: args.sourcePlanId,
    status: "active",
    assignedBy: args.author.uid,
    assignedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    updatedBy: args.author.uid,
  });
  await batch.commit();
  return ref.id;
}

/** Saves edits to a client's copy. Its client, status and assignment stay as they are. */
export async function saveClientPlan(id: string, plan: NutritionPlan, author: Author): Promise<void> {
  const content = resolvePlan(plan);
  await updateDoc(doc(db, CLIENT_PLANS, id), {
    ...content,
    // Fields the content may no longer have must be removed, not left behind.
    clientMessage: content.clientMessage ?? null,
    updatedAt: serverTimestamp(),
    updatedBy: author.uid,
  });
}

/** Stops the plan: the client no longer sees it. Their ticked days are kept. */
export async function archiveClientPlan(id: string): Promise<void> {
  await updateDoc(doc(db, CLIENT_PLANS, id), {
    status: "archived",
    archivedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
}

// ---- Daily ticks (written by the mobile app) --------------------------------------------------------------

export interface DayLog {
  id: string;
  userNutritionPlanId: string;
  date: string;
  dayTypeId: string;
  eatenCount: number;
  eatenMacros: Macros;
  targets: Macros;
}

const macrosOf = (v: unknown): Macros => {
  const m = (v ?? {}) as Partial<Macros>;
  const n = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : 0);
  return { calories: n(m.calories), protein: n(m.protein), carbs: n(m.carbs), fat: n(m.fat) };
};

/**
 * How much of a logged day the client ticked off: eaten calories over the day's calorie target, or (with no target)
 * ticked entries over the day type's entries. 1 = all of it.
 */
export function dayLogShare(log: DayLog, plan: ClientPlanContent): number {
  if (log.targets.calories > 0) return log.eatenMacros.calories / log.targets.calories;
  const day = plan.days.find((d) => d.id === log.dayTypeId);
  const total = day ? entryCount(day) : 0;
  return total > 0 ? log.eatenCount / total : 0;
}

/** The client's ticked days between two dates (YYYY-MM-DD, inclusive), oldest first. */
export async function fetchDayLogs(userId: string, from: string, to: string): Promise<DayLog[]> {
  const snap = await getDocs(
    query(
      collection(db, "nutritionDayLogs"),
      where("userId", "==", userId),
      where("date", ">=", from),
      where("date", "<=", to),
      orderBy("date", "asc")
    )
  );
  return snap.docs.map((d) => {
    const data = d.data();
    const eaten = data.eaten && typeof data.eaten === "object" ? data.eaten : {};
    return {
      id: d.id,
      userNutritionPlanId: String(data.userNutritionPlanId ?? ""),
      date: String(data.date ?? ""),
      dayTypeId: String(data.dayTypeId ?? ""),
      eatenCount: Object.keys(eaten).length,
      eatenMacros: macrosOf(data.eatenMacros),
      targets: macrosOf(data.targets),
    };
  });
}

/** Number of food lines in a day type (what the client can tick). */
export function entryCount(day: ClientPlanDay): number {
  return day.meals.reduce((n, m) => n + m.entries.length, 0);
}

/** The day type the client follows on a date: the one holding that weekday, else the first. */
export function dayTypeFor(plan: ClientPlanContent, date: Date): ClientPlanDay | undefined {
  const weekday = (date.getDay() + 6) % 7; // 0 = Monday
  return plan.days.find((d) => d.weekdays.includes(weekday)) ?? plan.days[0];
}
