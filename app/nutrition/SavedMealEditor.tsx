"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, Loader2 } from "lucide-react";
import { useSignedInCoach } from "@/lib/auth/AuthProvider";
import { useLocale, useMessages } from "@/lib/i18n/LocaleProvider";
import Breadcrumbs from "../components/Breadcrumbs";
import NutritionTabs from "./components/NutritionTabs";
import MealCard from "./components/MealCard";
import MacroPie from "./components/MacroPie";
import Toast, { useToast } from "./components/Toast";
import NutritionDataGate from "./components/NutritionDataGate";
import { MACRO_META, Meal, formatGrams, formatKcal, macrosForMeal, newId } from "./lib/foods";
import { foodStore, useFoods } from "./lib/foodItems";
import { canEditLibraryDoc } from "./lib/liveCollection";
import { MEAL_CATEGORIES, MealCategory, copyOfMeal, getSavedMeal, mealStore, saveSavedMeal, useSavedMeals } from "./lib/savedMeals";
import { useSaveShortcut, useUnsavedChangesWarning } from "./lib/useEditorGuards";
import { useAssignErrorMessage } from "./lib/useAssignErrorMessage";

type EditableMeal = Meal & { category?: MealCategory };

const snapshotOf = (m: EditableMeal) =>
  JSON.stringify({ name: m.name, items: m.items, category: m.category ?? null, timing: m.timing ?? "", note: m.note ?? "" });

interface InitialState {
  meal: EditableMeal;
  snapshot: string;
  notFound: boolean;
  /** Who wrote the stored meal (null for a new one). */
  createdBy: string | null;
}

function loadInitial(mealId?: string): InitialState {
  const empty: EditableMeal = { id: newId(), name: "", items: [] };
  if (!mealId) return { meal: empty, snapshot: snapshotOf(empty), notFound: false, createdBy: null };
  const stored = getSavedMeal(mealId);
  if (!stored) return { meal: empty, snapshot: snapshotOf(empty), notFound: true, createdBy: null };
  const meal = { id: stored.id, name: stored.name, items: stored.items, category: stored.category, timing: stored.timing, note: stored.note };
  return { meal, snapshot: snapshotOf(meal), notFound: false, createdBy: stored.createdBy };
}

/** The meal editor; waits for the meal library and foods to load from Firestore. Load via next/dynamic with ssr: false. */
export default function SavedMealEditor({ mealId }: { mealId?: string }) {
  const meals = useSavedMeals();
  const foods = useFoods();
  return (
    <NutritionDataGate
      snapshots={[meals, foods]}
      onRetry={() => {
        void mealStore.ready();
        void foodStore.ready();
      }}
    >
      <SavedMealEditorContent key={mealId ?? "new"} mealId={mealId} />
    </NutritionDataGate>
  );
}

function SavedMealEditorContent({ mealId }: { mealId?: string }) {
  const router = useRouter();
  const author = useSignedInCoach();
  const [initial] = useState(() => loadInitial(mealId));
  const [isNew, setIsNew] = useState(!mealId);
  const [meal, setMeal] = useState<EditableMeal>(initial.meal);
  const [savedSnapshot, setSavedSnapshot] = useState(initial.snapshot);
  const [saving, setSaving] = useState(false);
  const { locale } = useLocale();
  const copy = useMessages().nutrition;
  const data = useMessages().nutritionData;
  const errorMessage = useAssignErrorMessage();
  const { toast, show: showToast, dismiss: dismissToast } = useToast();

  // Another coach's meal opens read-and-copy: saving makes the caller's own copy, the original stays as it is.
  const ownsMeal = isNew || canEditLibraryDoc(initial.createdBy, author);
  const isDirty = snapshotOf(meal) !== savedSnapshot;
  const totals = macrosForMeal(meal);

  const save = async () => {
    if (saving || (ownsMeal && !isDirty)) return;
    setSaving(true);
    try {
      if (!ownsMeal) {
        const newMealId = await saveSavedMeal({ ...copyOfMeal(meal), category: meal.category }, copy.untitledMeal, author);
        setSavedSnapshot(snapshotOf(meal));
        router.replace(`/nutrition/meals/${newMealId}`);
        showToast({ message: data.copySaved });
        return;
      }
      const savedId = await saveSavedMeal(meal, copy.untitledMeal, author);
      const next = { ...meal, name: meal.name.trim() || copy.untitledMeal };
      setMeal(next);
      setSavedSnapshot(snapshotOf(next));
      if (isNew) {
        setIsNew(false);
        window.history.replaceState(null, "", `/nutrition/meals/${savedId}`);
      }
      showToast({ message: isNew ? copy.mealCreated : copy.changesSaved });
    } catch (error) {
      console.error("Error saving meal:", error);
      showToast({ message: errorMessage(error, copy.mealSaveFailed) });
    } finally {
      setSaving(false);
    }
  };

  useSaveShortcut(() => void save());
  useUnsavedChangesWarning(isDirty, copy.leaveWarning);

  if (initial.notFound) {
    return (
      <div className="w-full p-8">
        <Breadcrumbs
          items={[
            { label: copy.title, href: "/nutrition" },
            { label: copy.mealsTab, href: "/nutrition/meals" },
            { label: copy.notFound },
          ]}
        />
        <div className="mt-6 rounded-xl border border-border bg-card px-6 py-16 text-center">
          <h1 className="text-lg font-semibold text-card-foreground">{copy.mealMissingTitle}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{copy.mealMissingHint}</p>
          <Link
            href="/nutrition/meals"
            className="mt-6 inline-flex items-center rounded-lg border border-border bg-card px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            {copy.backToMeals}
          </Link>
        </div>
      </div>
    );
  }

  const title = meal.name.trim() || (isNew ? copy.newMeal : copy.untitledMeal);
  const status = saving
    ? copy.saving
    : !ownsMeal
      ? data.othersMealStatus
      : isDirty
        ? copy.unsaved
        : isNew
          ? copy.notSavedYet
          : copy.allSaved;

  return (
    <>
      <div className="w-full p-8">
        <div className="mb-8 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div className="min-w-0 flex-1">
            <Breadcrumbs
              items={[
                { label: copy.title, href: "/nutrition" },
                { label: copy.mealsTab, href: "/nutrition/meals" },
                { label: title },
              ]}
            />
            <h1 className="truncate text-3xl font-semibold tracking-tight text-foreground">{title}</h1>
            <p className="mt-1 max-w-xl text-sm text-muted-foreground">{copy.mealEditorHint}</p>
            <label className="mt-4 block w-48">
              <span className="text-xs font-medium text-muted-foreground">{copy.category}</span>
              <select
                value={meal.category ?? ""}
                onChange={(e) =>
                  setMeal((m) => ({ ...m, category: (e.target.value || undefined) as MealCategory | undefined }))
                }
                className="mt-1 h-9 w-full rounded-md border border-border bg-card px-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
              >
                <option value="">{copy.noCategory}</option>
                {MEAL_CATEGORIES.map((c) => (
                  <option key={c} value={c}>{copy[c]}</option>
                ))}
              </select>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-3 self-start md:shrink-0 md:self-auto">
            <span
              className={`flex items-center gap-1.5 text-sm ${isDirty ? "text-foreground" : "text-muted-foreground"}`}
              aria-live="polite"
            >
              {isDirty && ownsMeal ? (
                <span className="h-2 w-2 rounded-full bg-amber-500" aria-hidden />
              ) : !isNew && !saving && ownsMeal ? (
                <Check className="h-4 w-4" aria-hidden />
              ) : null}
              {status}
            </span>
            <button
              type="button"
              onClick={() => void save()}
              disabled={(ownsMeal && !isDirty) || saving}
              title={copy.saveShortcut}
              className="inline-flex items-center gap-2 rounded-lg bg-action px-4 py-2.5 text-sm font-medium text-white shadow-sm transition-colors hover:bg-action-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-action-hover"
            >
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              {!ownsMeal ? data.saveAsMyCopy : isNew ? copy.createMeal : copy.saveChanges}
            </button>
          </div>
        </div>

        <NutritionTabs />

        <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,1fr)_300px]">
          <MealCard meal={meal} onChange={(next) => setMeal((m) => ({ ...next, category: m.category }))} />
          <div className="space-y-4 xl:sticky xl:top-8">
            <aside className="rounded-xl border border-border bg-card p-5 shadow-sm" aria-label={copy.mealTotals}>
              <p className="text-sm font-medium text-muted-foreground">{copy.mealTotals}</p>
              <p className="mt-1 text-3xl font-semibold tracking-tight tabular-nums text-card-foreground">
                {formatKcal(totals.calories, locale)}
                <span className="ml-1 text-base font-normal text-muted-foreground">{copy.kcal}</span>
              </p>
              <p className="mt-1 text-xs text-muted-foreground">{copy.mealFoodCount(meal.items.length)}</p>
              <dl className="mt-4 space-y-2 text-sm">
                {MACRO_META.map((m) => (
                  <div key={m.key} className="flex items-center justify-between">
                    <dt className="flex items-center gap-2 text-muted-foreground">
                      <span className={`h-2 w-2 rounded-full ${m.dotClass}`} aria-hidden />
                      {copy[m.key]}
                    </dt>
                    <dd className="tabular-nums font-medium text-card-foreground">{formatGrams(totals[m.key], locale)} g</dd>
                  </div>
                ))}
              </dl>
            </aside>
            <MacroPie totals={totals} />
          </div>
        </div>
      </div>

      <Toast toast={toast} onDismiss={dismissToast} />
    </>
  );
}
