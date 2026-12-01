import type { Food } from "./foods";

// Browser-only storage, like planStore and savedMeals, until foods get a Firestore collection (see /schema-change).
const STORAGE_KEY = "beshaped:custom-foods";

/**
 * A food the coach added, usually from a packet label. Stored with values per 100 g like the built-in foods.
 * Deleting only archives it: plans and saved meals that use it keep their numbers, it just leaves the picker.
 */
export interface CustomFood extends Food {
  custom: true;
  archived?: boolean;
  createdAt: string;
  updatedAt: string;
}

let cache: CustomFood[] | null = null;
const listeners = new Set<() => void>();

function readAll(): CustomFood[] {
  if (cache) return cache;
  if (typeof window === "undefined") return [];
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
    cache = Array.isArray(parsed) ? (parsed as CustomFood[]) : [];
  } catch {
    cache = [];
  }
  return cache;
}

function writeAll(foods: CustomFood[]) {
  cache = foods;
  localStorage.setItem(STORAGE_KEY, JSON.stringify(foods));
  listeners.forEach((l) => l());
}

// Another tab changed the list: drop the cache so the next read sees it.
if (typeof window !== "undefined") {
  window.addEventListener("storage", (e) => {
    if (e.key !== STORAGE_KEY) return;
    cache = null;
    listeners.forEach((l) => l());
  });
}

/** For useSyncExternalStore: re-render when custom foods change. */
export function subscribeCustomFoods(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** All custom foods, archived ones included (lookups need them). Same array until something changes. */
export function getCustomFoodsSnapshot(): CustomFood[] {
  return readAll();
}

export function getCustomFood(id: string): CustomFood | undefined {
  return readAll().find((f) => f.id === id);
}

export type CustomFoodInput = Omit<CustomFood, "id" | "custom" | "createdAt" | "updatedAt" | "nameAf"> & { id?: string };

export function saveCustomFood(input: CustomFoodInput): CustomFood {
  const foods = readAll();
  const now = new Date().toISOString();
  const existing = input.id ? foods.find((f) => f.id === input.id) : undefined;
  const saved: CustomFood = {
    ...input,
    id: existing?.id ?? input.id ?? `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    name: input.name.trim(),
    // Custom foods have one name; the Afrikaans field the built-in list uses just repeats it.
    nameAf: input.name.trim(),
    custom: true,
    archived: false,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };
  writeAll(existing ? foods.map((f) => (f.id === saved.id ? saved : f)) : [saved, ...foods]);
  return saved;
}

export function setCustomFoodArchived(id: string, archived: boolean) {
  writeAll(readAll().map((f) => (f.id === id ? { ...f, archived, updatedAt: new Date().toISOString() } : f)));
}
