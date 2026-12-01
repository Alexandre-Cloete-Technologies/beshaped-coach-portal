"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { BookOpen, Check, Loader2, Plus, UtensilsCrossed } from "lucide-react";
import { useLocale, useMessages } from "@/lib/i18n/LocaleProvider";
import Breadcrumbs from "../components/Breadcrumbs";
import MealCard from "./components/MealCard";
import MacroSummary from "./components/MacroSummary";
import MacroPie from "./components/MacroPie";
import SavedMealPicker from "./components/SavedMealPicker";
import { ClientMessageCard, GuidelinesCard, SupplementsCard } from "./components/PlanContent";
import DayTypeBar from "./components/DayTypeBar";
import Toast, { useToast } from "./components/Toast";
import {
  MACRO_META,
  MacroGoals,
  MacroKey,
  Meal,
  NutritionPlan,
  PlanDay,
  planDays,
  formatGrams,
  formatKcal,
  macroGoalIsSet,
  macroGoalShares,
  macroRangeForMeals,
  macrosForMeal,
  newId,
  sumMacros,
} from "./lib/foods";
import { getPlanDefaults, mergeDefaultGuidelines, savePlanDefaults } from "./lib/planDefaults";
import { getPlan, savePlan } from "./lib/planStore";
import { useSaveShortcut, useUnsavedChangesWarning } from "./lib/useEditorGuards";
import { SavedMeal, copyOfMeal, guessCategory, saveSavedMeal } from "./lib/savedMeals";

const dashedButtonClass =
  "flex items-center justify-center gap-2 rounded-xl border border-dashed border-border py-4 text-sm font-medium text-muted-foreground transition-colors hover:border-beshaped-dark-green hover:text-beshaped-dark-green focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

const snapshotOf = (p: NutritionPlan) =>
  JSON.stringify({
    name: p.name,
    days: planDays(p),
    notes: p.notes ?? "",
    clientMessage: p.clientMessage ?? {},
    guidelines: p.guidelines ?? [],
    supplements: p.supplements ?? [],
    supplementsFromCoach: p.supplementsFromCoach ?? false,
  });

/** The editable plan from a stored one (or a just-saved one), without storage fields like id and dates. */
const planFields = (p: NutritionPlan): NutritionPlan => ({
  name: p.name,
  days: planDays(p),
  meals: p.meals,
  notes: p.notes ?? "",
  goals: p.goals,
  clientMessage: p.clientMessage,
  guidelines: p.guidelines,
  supplements: p.supplements,
  supplementsFromCoach: p.supplementsFromCoach,
});

interface InitialState {
  plan: NutritionPlan;
  snapshot: string;
  notFound: boolean;
}

function loadInitial(planId?: string): InitialState {
  const empty: NutritionPlan = planFields({ name: "", meals: [], notes: "" });
  if (!planId) return { plan: empty, snapshot: snapshotOf(empty), notFound: false };
  const stored = getPlan(planId);
  if (!stored) return { plan: empty, snapshot: snapshotOf(empty), notFound: true };
  const plan = planFields(stored);
  return { plan, snapshot: snapshotOf(plan), notFound: false };
}

/** Client-only (reads localStorage on first render); load via next/dynamic with ssr: false. */
export default function NutritionBuilder({ planId: initialPlanId }: { planId?: string }) {
  const [initial] = useState(() => loadInitial(initialPlanId));
  const [planId, setPlanId] = useState(initialPlanId);
  const [plan, setPlan] = useState<NutritionPlan>(initial.plan);
  const [savedSnapshot, setSavedSnapshot] = useState(initial.snapshot);
  const [saving, setSaving] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const [notesDraft, setNotesDraft] = useState("");
  const [savedPicker, setSavedPicker] = useState<"empty" | "footer" | null>(null);
  const copy = useMessages().nutrition;
  const { locale } = useLocale();
  const mealSuggestions = [1, 2, 3, 4].map((n) => copy.mealNumber(n));
  const { toast, show: showToast, dismiss: dismissToast } = useToast();

  const isNew = !planId;
  const isDirty = snapshotOf(plan) !== savedSnapshot;
  const extra = useMessages().nutritionExtra;

  // Day types: the selected one's meals and targets are what the page edits below.
  const days = planDays(plan);
  const [activeDayId, setActiveDayId] = useState(() => days[0].id);
  const activeDay = days.find((d) => d.id === activeDayId) ?? days[0];
  const meals = activeDay.meals;
  const totals = useMemo(() => sumMacros(meals.map(macrosForMeal)), [meals]);
  const dayRange = useMemo(() => macroRangeForMeals(meals), [meals]);

  const updateDay = (dayId: string, change: (d: PlanDay) => PlanDay) =>
    setPlan((p) => ({ ...p, days: planDays(p).map((d) => (d.id === dayId ? change(d) : d)) }));
  const setDayMeals = (dayId: string, change: (meals: Meal[]) => Meal[]) =>
    updateDay(dayId, (d) => ({ ...d, meals: change(d.meals) }));

  const dayLabel = (d: PlanDay) => d.name.trim() || extra.everyDay;

  /** A weekday belongs to one day type: giving it to this one takes it off the others. */
  const setWeekdays = (dayId: string, weekdays: number[]) =>
    setPlan((p) => ({
      ...p,
      days: planDays(p).map((d) =>
        d.id === dayId
          ? { ...d, weekdays: [...weekdays].sort() }
          : { ...d, weekdays: d.weekdays.filter((w) => !weekdays.includes(w)) }
      ),
    }));

  const addDay = (mode: "copy" | "empty") => {
    const current = planDays(plan);
    // A plan's first split: its unnamed "every day" becomes the training day.
    const named =
      current.length === 1 && !current[0].name.trim() ? [{ ...current[0], name: extra.dayPresets[0] }] : current;
    const used = new Set(named.map((d) => d.name.trim().toLowerCase()));
    const source = named.find((d) => d.id === activeDay.id) ?? named[0];
    // Training day ↔ rest day: the new one is whichever type isn't used yet, else the opposite of the current.
    const [training, rest] = extra.dayPresets;
    const name =
      extra.dayPresets.find((p) => !used.has(p.toLowerCase())) ??
      (source.name.trim().toLowerCase() === training.toLowerCase() ? rest : training);
    const day: PlanDay = {
      id: newId(),
      name,
      weekdays: [],
      meals: mode === "copy" ? source.meals.map(copyOfMeal) : [],
      goals: mode === "copy" && source.goals ? { ...source.goals } : undefined,
    };
    setPlan((p) => ({ ...p, days: [...named, day] }));
    setActiveDayId(day.id);
  };

  const deleteDay = (dayId: string) => {
    const current = planDays(plan);
    const index = current.findIndex((d) => d.id === dayId);
    if (index === -1 || current.length < 2) return;
    const removed = current[index];
    setPlan((p) => ({ ...p, days: planDays(p).filter((d) => d.id !== dayId) }));
    setActiveDayId(current[index === 0 ? 1 : index - 1].id);
    showToast({
      message: extra.dayDeleted(dayLabel(removed)),
      action: {
        label: copy.undo,
        onClick: () => {
          setPlan((p) => {
            const next = [...planDays(p)];
            next.splice(Math.min(index, next.length), 0, removed);
            return { ...p, days: next };
          });
          setActiveDayId(removed.id);
        },
      },
    });
  };

  const loadDefaults = () => {
    const defaults = getPlanDefaults();
    if (!defaults) {
      showToast({ message: extra.noDefaults });
      return;
    }
    setPlan((p) => ({
      ...p,
      guidelines: mergeDefaultGuidelines(p.guidelines ?? [], defaults.guidelines),
      clientMessage: p.clientMessage?.message?.trim()
        ? p.clientMessage
        : { ...p.clientMessage, message: defaults.message ?? p.clientMessage?.message },
    }));
    showToast({ message: extra.defaultsLoaded });
  };

  const saveDefaults = () => {
    savePlanDefaults(plan.guidelines ?? [], plan.clientMessage?.message);
    showToast({ message: extra.defaultsSaved });
  };

  const save = () => {
    if (saving || !isDirty) return;
    setSaving(true);
    try {
      const saved = savePlan({ ...plan, name: plan.name.trim() || copy.untitled, id: planId });
      const next = planFields(saved);
      setPlan(next);
      setSavedSnapshot(snapshotOf(next));
      if (!planId) {
        setPlanId(saved.id);
        window.history.replaceState(null, "", `/nutrition/${saved.id}`);
      }
      showToast({ message: isNew ? copy.planCreated : copy.changesSaved });
    } catch (error) {
      console.error("Error saving nutrition plan:", error);
      showToast({ message: copy.saveFailed });
    } finally {
      setSaving(false);
    }
  };

  const openNotes = () => {
    setNotesDraft(plan.notes ?? "");
    setNotesOpen(true);
  };

  const closeNotes = () => setNotesOpen(false);

  const saveNotes = () => {
    setPlan((p) => ({ ...p, notes: notesDraft }));
    setNotesOpen(false);
  };

  useEffect(() => {
    if (!notesOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeNotes();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [notesOpen]);

  useSaveShortcut(save);
  useUnsavedChangesWarning(isDirty, copy.leaveWarning);

  const nextMealName = () => {
    const used = new Set(meals.map((m) => m.name));
    let n = 1;
    while (used.has(copy.mealNumber(n))) n += 1;
    return copy.mealNumber(n);
  };

  const addMeal = (name = nextMealName()) =>
    setDayMeals(activeDay.id, (ms) => [...ms, { id: newId(), name, items: [] }]);

  const updateMeal = (meal: Meal) => setDayMeals(activeDay.id, (ms) => ms.map((m) => (m.id === meal.id ? meal : m)));

  const deleteMeal = (mealId: string) => {
    const dayId = activeDay.id;
    const index = meals.findIndex((m) => m.id === mealId);
    if (index === -1) return;
    const removed = meals[index];
    setDayMeals(dayId, (ms) => ms.filter((m) => m.id !== mealId));
    showToast({
      message: copy.deletedNamed(removed.name || copy.mealFallback),
      action: {
        label: copy.undo,
        onClick: () =>
          setDayMeals(dayId, (ms) => {
            const next = [...ms];
            next.splice(Math.min(index, next.length), 0, removed);
            return next;
          }),
      },
    });
  };

  const addSavedMeal = (saved: SavedMeal) => {
    setDayMeals(activeDay.id, (ms) => [...ms, copyOfMeal(saved)]);
    setSavedPicker(null);
    showToast({ message: copy.addedNamed(saved.name) });
  };

  const saveMealToLibrary = (meal: Meal) => {
    const saved = saveSavedMeal(
      { ...copyOfMeal(meal), category: guessCategory(meal.name) },
      copy.untitledMeal
    );
    showToast({ message: copy.savedToLibrary(saved.name) });
  };

  if (initial.notFound) {
    return (
      <div className="w-full p-8">
        <Breadcrumbs items={[{ label: copy.title, href: "/nutrition" }, { label: copy.notFound }]} />
        <div className="mt-6 rounded-xl border border-border bg-card px-6 py-16 text-center">
          <h1 className="text-lg font-semibold text-card-foreground">{copy.missingTitle}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{copy.missingHint}</p>
          <Link
            href="/nutrition"
            className="mt-6 inline-flex items-center rounded-lg border border-border bg-card px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            {copy.backToPlans}
          </Link>
        </div>
      </div>
    );
  }

  const hasMeals = meals.length > 0;
  const status = saving ? copy.saving : isDirty ? copy.unsaved : isNew ? copy.notSavedYet : copy.allSaved;

  return (
    <>
      <div className="w-full p-8">
        <div className="mb-8 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div className="min-w-0 flex-1">
            <Breadcrumbs
              items={[
                { label: copy.title, href: "/nutrition" },
                { label: isNew ? copy.newPlan : plan.name || copy.untitled },
              ]}
            />
            <input
              value={plan.name}
              onChange={(e) => setPlan((p) => ({ ...p, name: e.target.value }))}
              aria-label={copy.planName}
              placeholder={copy.untitled}
              className="w-full max-w-xl bg-transparent py-0.5 text-4xl font-normal tracking-tight text-foreground placeholder:text-muted-foreground/70 focus:outline-none"
            />
            <div className="mt-3 flex items-start justify-between gap-6">
              <p className="max-w-xl text-sm text-muted-foreground">{copy.builderHint}</p>
              <button
                type="button"
                onClick={openNotes}
                className="h-16 w-52 shrink-0 rounded-md border border-border bg-muted/50 px-3 py-2 text-left transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="block text-xs font-medium text-foreground">{copy.notes}</span>
                <span className={`mt-1 line-clamp-2 block text-xs ${plan.notes?.trim() ? "text-foreground" : "text-muted-foreground"}`}>
                  {plan.notes?.trim() || copy.notesHint}
                </span>
              </button>
            </div>

          </div>

          <div className="flex shrink-0 items-center gap-3 self-start md:self-auto">
            <span
              className={`flex items-center gap-1.5 text-sm ${isDirty ? "text-foreground" : "text-muted-foreground"}`}
              aria-live="polite"
            >
              {isDirty ? (
                <span className="h-2 w-2 rounded-full bg-amber-500" aria-hidden />
              ) : !isNew && !saving ? (
                <Check className="h-4 w-4" aria-hidden />
              ) : null}
              {status}
            </span>
            <button
              type="button"
              onClick={save}
              disabled={!isDirty || saving}
              title={copy.saveShortcut}
              className="inline-flex items-center gap-2 rounded-lg bg-action px-4 py-2.5 text-sm font-medium text-white shadow-sm transition-colors hover:bg-action-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-action-hover"
            >
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              {isNew ? copy.createPlan : copy.saveChanges}
            </button>
          </div>
        </div>

        {/* Totals sit beside the meals once there are some; until then the plan uses the full width. */}
        <div className={`grid grid-cols-1 items-start gap-6 ${hasMeals ? "lg:grid-cols-[minmax(0,1fr)_300px]" : ""}`}>
          <div className="space-y-4">
            <ClientMessageCard
              value={plan.clientMessage}
              onChange={(clientMessage) => setPlan((p) => ({ ...p, clientMessage }))}
            />
            <DayTypeBar
              days={days}
              activeId={activeDay.id}
              onSelect={setActiveDayId}
              onRename={(id, name) => updateDay(id, (d) => ({ ...d, name }))}
              onWeekdays={setWeekdays}
              onAdd={addDay}
              onDelete={deleteDay}
            >
              <GoalFields
                goals={activeDay.goals}
                totals={totals}
                onChange={(key, value) =>
                  updateDay(activeDay.id, (d) => ({ ...d, goals: { ...d.goals, [key]: value } }))
                }
              />
            </DayTypeBar>
            {hasMeals ? (
              <>
              {meals.map((meal) => (
                <MealCard
                  key={meal.id}
                  meal={meal}
                  onChange={updateMeal}
                  onDelete={() => deleteMeal(meal.id)}
                  onSaveToLibrary={() => saveMealToLibrary(meal)}
                />
              ))}
              <div className="relative flex gap-3">
                <button
                  type="button"
                  onClick={() => addMeal()}
                  className={`flex-1 ${dashedButtonClass}`}
                >
                  <Plus className="h-4 w-4" />
                  {copy.addMeal}
                </button>
                <button
                  type="button"
                  onClick={() => setSavedPicker(savedPicker === "footer" ? null : "footer")}
                  aria-expanded={savedPicker === "footer"}
                  className={`flex-1 ${dashedButtonClass}`}
                >
                  <BookOpen className="h-4 w-4" />
                  {copy.addSavedMeal}
                </button>
                {savedPicker === "footer" && (
                  <SavedMealPicker placement="above" onSelect={addSavedMeal} onClose={() => setSavedPicker(null)} />
                )}
              </div>
              </>
            ) : (
          <div className="flex flex-col items-center rounded-xl border border-dashed border-border bg-card px-6 py-16 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-beshaped-green/10 text-beshaped-dark-green">
              <UtensilsCrossed className="h-6 w-6" />
            </div>
            <h2 className="mt-4 text-lg font-semibold text-card-foreground">{copy.firstMeal}</h2>
            <p className="mt-1 max-w-sm text-sm text-muted-foreground">{copy.firstMealHint}</p>
            <div className="mt-6 flex flex-wrap justify-center gap-2">
              {mealSuggestions.map((name) => (
                <button
                  key={name}
                  type="button"
                  onClick={() => addMeal(name)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-2 text-sm font-medium text-foreground transition-colors hover:border-beshaped-dark-green hover:text-beshaped-dark-green focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Plus className="h-4 w-4" />
                  {name}
                </button>
              ))}
            </div>
            <div className="relative mt-3 w-full max-w-md">
              <button
                type="button"
                onClick={() => setSavedPicker(savedPicker === "empty" ? null : "empty")}
                aria-expanded={savedPicker === "empty"}
                className="inline-flex items-center gap-1.5 rounded-md px-2 py-1.5 text-sm font-medium text-beshaped-dark-green transition-colors hover:bg-beshaped-green/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <BookOpen className="h-4 w-4" />
                {copy.addSavedMeal}
              </button>
              {savedPicker === "empty" && (
                <SavedMealPicker onSelect={addSavedMeal} onClose={() => setSavedPicker(null)} />
              )}
            </div>
          </div>
            )}
            <GuidelinesCard
              guidelines={plan.guidelines ?? []}
              onChange={(guidelines) => setPlan((p) => ({ ...p, guidelines }))}
              onLoadDefaults={loadDefaults}
              onSaveDefaults={saveDefaults}
            />
            <SupplementsCard
              supplements={plan.supplements ?? []}
              fromCoach={plan.supplementsFromCoach ?? false}
              onChange={(supplements) => setPlan((p) => ({ ...p, supplements }))}
              onFromCoachChange={(supplementsFromCoach) => setPlan((p) => ({ ...p, supplementsFromCoach }))}
            />
          </div>
          {hasMeals && (
            <div className="space-y-4 lg:sticky lg:top-8">
              <MacroSummary totals={totals} mealCount={meals.length} goals={activeDay.goals} />
              {Math.abs(dayRange.max.calories - dayRange.min.calories) >= 0.5 && (
                <p className="px-1 text-xs tabular-nums text-muted-foreground">
                  {extra.rangeTotals(formatKcal(dayRange.min.calories, locale), formatKcal(dayRange.max.calories, locale))}
                </p>
              )}
              <MacroPie totals={totals} />
            </div>
          )}
        </div>
      </div>

      {notesOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={closeNotes}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="plan-notes-title"
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[85vh] w-full max-w-2xl flex-col rounded-xl border border-border bg-card p-6 shadow-xl"
          >
            <h2 id="plan-notes-title" className="text-lg font-semibold text-card-foreground">
              {copy.notesTitle}
            </h2>
            <textarea
              autoFocus
              value={notesDraft}
              onChange={(e) => setNotesDraft(e.target.value)}
              placeholder={copy.notesPlaceholder}
              className="mt-4 h-[min(28rem,60vh)] w-full resize-none overflow-y-auto rounded-md border border-border bg-card px-4 py-3 text-base leading-relaxed text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={closeNotes}
                className="rounded-lg border border-border bg-card px-3 py-2 text-sm font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {copy.notesCancel}
              </button>
              <button
                type="button"
                onClick={saveNotes}
                className="rounded-lg bg-action px-3 py-2 text-sm font-medium text-white transition-colors hover:bg-action-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {copy.notesDone}
              </button>
            </div>
          </div>
        </div>
      )}

      <Toast toast={toast} onDismiss={dismissToast} />
    </>
  );
}

function GoalFields({
  goals,
  totals,
  onChange,
}: {
  goals?: MacroGoals;
  totals: { calories: number; protein: number; carbs: number; fat: number };
  onChange: (key: keyof MacroGoals, value: number | undefined) => void;
}) {
  const { locale } = useLocale();
  const copy = useMessages().nutrition;
  const labelFor: Record<MacroKey, string> = {
    protein: copy.protein,
    carbs: copy.carbs,
    fat: copy.fat,
  };
  const fields: {
    key: keyof MacroGoals;
    label: string;
    unit: string;
    current: number;
    kcalPerGram?: number;
    format: (n: number) => string;
  }[] = [
    { key: "calories", label: copy.calories, unit: copy.kcal, current: totals.calories, format: (n) => formatKcal(n, locale) },
    { key: "protein", label: copy.protein, unit: "g", current: totals.protein, kcalPerGram: 4, format: (n) => formatGrams(n, locale) },
    { key: "carbs", label: copy.carbs, unit: "g", current: totals.carbs, kcalPerGram: 4, format: (n) => formatGrams(n, locale) },
    { key: "fat", label: copy.fat, unit: "g", current: totals.fat, kcalPerGram: 9, format: (n) => formatGrams(n, locale) },
  ];

  const shares = macroGoalShares(goals);
  const calorieGoal = goals?.calories;
  const hasCalorieGoal = calorieGoal != null && calorieGoal > 0;
  const usedKcal = shares.reduce((sum, share) => sum + share.kcal, 0);
  const remainingKcal = hasCalorieGoal ? calorieGoal - usedKcal : 0;
  const openMacros = MACRO_META.filter((meta) => !macroGoalIsSet(goals, meta.key));
  const budgetScale = hasCalorieGoal ? Math.max(calorieGoal, usedKcal) : 0;
  const budgetNote = goalBudgetNote({
    copy,
    locale,
    labelFor,
    hasShares: shares.length > 0,
    usedKcal,
    hasCalorieGoal,
    remainingKcal,
    openMacros: openMacros.map((meta) => meta.key),
  });

  return (
    <div className="mt-4 max-w-2xl">
      <p className="text-xs font-medium text-muted-foreground">{copy.goals}</p>
      <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {fields.map((field) => {
          const goal = goals?.[field.key];
          const reached = goal && goal > 0 ? Math.min(100, (field.current / goal) * 100) : 0;
          return (
            <label key={field.key} className="block">
              <span className="text-xs text-muted-foreground">{field.label}</span>
              <span className="relative mt-1 block">
                <input
                  type="number"
                  min={0}
                  inputMode="decimal"
                  value={goal ?? ""}
                  onChange={(e) => {
                    const raw = e.target.value;
                    const n = Number(raw);
                    onChange(field.key, raw.trim() === "" || !Number.isFinite(n) || n < 0 ? undefined : n);
                  }}
                  aria-label={field.label}
                  className="h-9 w-full rounded-md border border-border bg-card pl-2 pr-8 text-sm tabular-nums text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                />
                <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">
                  {field.unit}
                </span>
              </span>
              {field.kcalPerGram != null && goal != null && goal > 0 && (
                <span className="mt-1 block text-[11px] tabular-nums text-muted-foreground">
                  {copy.goalMacroKcal(field.format(goal), String(field.kcalPerGram), formatKcal(goal * field.kcalPerGram, locale))}
                </span>
              )}
              {goal != null && goal > 0 && (
                <span className="mt-1.5 block">
                  <span className="block h-1.5 overflow-hidden rounded-full bg-muted">
                    <span className="block h-full rounded-full bg-beshaped-dark-green" style={{ width: `${reached}%` }} />
                  </span>
                  <span className="mt-1 block text-[11px] tabular-nums text-muted-foreground">
                    {copy.goalProgress(field.format(field.current), field.format(goal))}
                  </span>
                </span>
              )}
            </label>
          );
        })}
      </div>
      {hasCalorieGoal && shares.length > 0 && (
        <div className="mt-3 flex h-2 overflow-hidden rounded-full bg-muted" aria-hidden>
          {shares.map((share) => {
            const meta = MACRO_META.find((item) => item.key === share.key);
            return (
              <div
                key={share.key}
                className={meta?.barClass}
                style={{ width: `${(share.kcal / budgetScale) * 100}%` }}
              />
            );
          })}
        </div>
      )}
      {budgetNote && (
        <p className={`mt-1.5 text-xs tabular-nums ${remainingKcal < -0.5 ? "text-amber-700" : "text-muted-foreground"}`}>
          {budgetNote}
        </p>
      )}
    </div>
  );
}

function goalBudgetNote({
  copy,
  locale,
  labelFor,
  hasShares,
  usedKcal,
  hasCalorieGoal,
  remainingKcal,
  openMacros,
}: {
  copy: ReturnType<typeof useMessages>["nutrition"];
  locale: "en" | "af";
  labelFor: Record<MacroKey, string>;
  hasShares: boolean;
  usedKcal: number;
  hasCalorieGoal: boolean;
  remainingKcal: number;
  openMacros: MacroKey[];
}): string | null {
  if (!hasCalorieGoal) return null;

  const roundedLeft = Math.round(remainingKcal);
  const openLabels = openMacros.map((key) => labelFor[key].toLocaleLowerCase(locale === "af" ? "af" : "en"));
  let remainder: string;
  if (roundedLeft <= -1) {
    remainder = copy.goalOver(formatKcal(Math.abs(remainingKcal), locale));
  } else if (roundedLeft >= 1 && openMacros.length === 1) {
    const only = MACRO_META.find((meta) => meta.key === openMacros[0]);
    remainder = copy.goalLeftGrams(
      formatKcal(remainingKcal, locale),
      openLabels[0],
      formatGrams(only ? remainingKcal / only.kcalPerGram : 0, locale)
    );
  } else if (roundedLeft >= 1 && openMacros.length > 1) {
    remainder = copy.goalLeft(formatKcal(remainingKcal, locale), copy.listAnd(openLabels));
  } else if (roundedLeft >= 1) {
    remainder = copy.goalUnassigned(formatKcal(remainingKcal, locale));
  } else if (hasShares) {
    remainder = copy.goalFull;
  } else {
    remainder = copy.goalLeft(formatKcal(remainingKcal, locale), copy.listAnd(openLabels));
  }

  if (!hasShares) return remainder;
  return `${copy.goalUsed(formatKcal(usedKcal, locale))} · ${remainder}`;
}
