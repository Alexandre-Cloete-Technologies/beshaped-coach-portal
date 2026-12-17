"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FirebaseError } from "firebase/app";
import { doc, getDoc } from "firebase/firestore";
import { Archive, BookOpen, Check, Loader2, Plus, StickyNote, UtensilsCrossed } from "lucide-react";
import { db } from "@/lib/firebase/config";
import { useSignedInCoach } from "@/lib/auth/AuthProvider";
import { isClientInScope } from "@/lib/coachScope";
import { useLocale, useMessages } from "@/lib/i18n/LocaleProvider";
import Breadcrumbs from "../components/Breadcrumbs";
import MealCard from "./components/MealCard";
import MacroSummary from "./components/MacroSummary";
import MacroPie from "./components/MacroPie";
import SavedMealPicker from "./components/SavedMealPicker";
import { ClientMessageCard, GuidelinesCard, SupplementsCard } from "./components/PlanContent";
import DayTypeBar from "./components/DayTypeBar";
import Toast, { useToast } from "./components/Toast";
import NutritionDataGate, { NutritionLoadError } from "./components/NutritionDataGate";
import { NutritionSkeleton } from "./components/NutritionShell";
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
import { getPlan, planStore, savePlan, usePlans } from "./lib/planStore";
import { useSaveShortcut, useUnsavedChangesWarning } from "./lib/useEditorGuards";
import { SavedMeal, copyOfMeal, guessCategory, saveSavedMeal } from "./lib/savedMeals";
import { foodStore, useFoods } from "./lib/foodItems";
import { canEditLibraryDoc } from "./lib/liveCollection";
import { getClientPlan, planFromClientPlan, saveClientPlan, type ClientPlan } from "./lib/clientPlans";
import { useAssignErrorMessage } from "./lib/useAssignErrorMessage";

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
  /** Who wrote the stored template (null for a new one or a client's plan). */
  createdBy: string | null;
}

const EMPTY_PLAN: NutritionPlan = planFields({ name: "", meals: [], notes: "" });

function loadTemplate(planId?: string): InitialState {
  if (!planId) return { plan: EMPTY_PLAN, snapshot: snapshotOf(EMPTY_PLAN), notFound: false, createdBy: null };
  const stored = getPlan(planId);
  if (!stored) return { plan: EMPTY_PLAN, snapshot: snapshotOf(EMPTY_PLAN), notFound: true, createdBy: null };
  const plan = planFields(stored);
  return { plan, snapshot: snapshotOf(plan), notFound: false, createdBy: stored.createdBy };
}

/** A client's own copy, opened from their page: who it belongs to and whether it is still the one they follow. */
interface ClientContext {
  clientPlanId: string;
  clientId: string;
  clientName: string;
  archived: boolean;
}

/**
 * The plan builder. With `planId` (or nothing, for a new plan) it edits a template in the library; with
 * `clientPlanId` it edits one client's own copy (userNutritionPlans), which never changes the template.
 * Load via next/dynamic with ssr: false.
 */
export default function NutritionBuilder({ planId, clientPlanId }: { planId?: string; clientPlanId?: string }) {
  if (clientPlanId) return <ClientPlanBuilder clientPlanId={clientPlanId} />;
  return <TemplateBuilder planId={planId} />;
}

function TemplateBuilder({ planId }: { planId?: string }) {
  const plans = usePlans();
  const foods = useFoods();
  return (
    <NutritionDataGate
      snapshots={[plans, foods]}
      onRetry={() => {
        void planStore.ready();
        void foodStore.ready();
      }}
    >
      <TemplateBuilderLoaded planId={planId} />
    </NutritionDataGate>
  );
}

function TemplateBuilderLoaded({ planId }: { planId?: string }) {
  const [initial] = useState(() => loadTemplate(planId));
  return <BuilderContent initial={initial} initialPlanId={planId} />;
}

type ClientLoad =
  | { state: "loading" }
  | { state: "error"; reason: "missing" | "failed" }
  | { state: "ready"; plan: ClientPlan; clientName: string };

function ClientPlanBuilder({ clientPlanId }: { clientPlanId: string }) {
  const foods = useFoods();
  const copy = useMessages().nutritionData;
  const { uid, role } = useSignedInCoach();
  const [load, setLoad] = useState<ClientLoad>({ state: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const plan = await getClientPlan(clientPlanId);
        if (!plan) {
          if (!cancelled) setLoad({ state: "error", reason: "missing" });
          return;
        }
        const user = await getDoc(doc(db, "users", plan.userId));
        // Only the client's own coach (or an admin) opens it; anyone else sees "not found", as on the client page.
        if (!user.exists() || !isClientInScope({ uid, role }, user.data())) {
          if (!cancelled) setLoad({ state: "error", reason: "missing" });
          return;
        }
        const clientName = String(user.get("displayName") || user.get("username") || user.get("email") || copy.aClient);
        if (!cancelled) setLoad({ state: "ready", plan, clientName });
      } catch (error) {
        // Another coach's client's plan reads as missing, the same as on the client page.
        if (error instanceof FirebaseError && error.code === "permission-denied") {
          if (!cancelled) setLoad({ state: "error", reason: "missing" });
          return;
        }
        console.error("Error loading the client's nutrition plan:", error);
        if (!cancelled) setLoad({ state: "error", reason: "failed" });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [clientPlanId, attempt, copy.aClient, uid, role]);

  if (load.state === "error" && load.reason === "missing") return <ClientPlanMissing />;
  const retry = () => {
    setLoad({ state: "loading" });
    setAttempt((n) => n + 1);
    void foodStore.ready();
  };
  if (load.state === "error") return <NutritionLoadError onRetry={retry} />;
  if (load.state === "loading") return <NutritionSkeleton />;
  const plan = planFields(planFromClientPlan(load.plan));
  return (
    <NutritionDataGate snapshots={[foods]} onRetry={retry}>
      <BuilderContent
        initial={{ plan, snapshot: snapshotOf(plan), notFound: false, createdBy: null }}
        client={{
          clientPlanId,
          clientId: load.plan.userId,
          clientName: load.clientName,
          archived: load.plan.status === "archived",
        }}
      />
    </NutritionDataGate>
  );
}

function ClientPlanMissing() {
  const copy = useMessages().nutritionData;
  return (
    <div className="w-full p-8">
      <Breadcrumbs items={[{ label: copy.clients, href: "/clients" }, { label: copy.clientPlanMissing }]} />
      <div className="mt-6 rounded-xl border border-border bg-card px-6 py-16 text-center">
        <h1 className="text-lg font-semibold text-card-foreground">{copy.clientPlanMissing}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{copy.clientPlanMissingHint}</p>
        <Link
          href="/clients"
          className="mt-6 inline-flex items-center rounded-lg border border-border bg-card px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
        >
          {copy.backToClients}
        </Link>
      </div>
    </div>
  );
}

function BuilderContent({
  initial,
  initialPlanId,
  client,
}: {
  initial: InitialState;
  initialPlanId?: string;
  /** Set when editing a client's own copy instead of a template. */
  client?: ClientContext;
}) {
  const router = useRouter();
  const author = useSignedInCoach();
  const errorMessage = useAssignErrorMessage();
  const data = useMessages().nutritionData;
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

  const isNew = !client && !planId;
  const isDirty = snapshotOf(plan) !== savedSnapshot;
  // Another coach's template opens read-and-copy: saving makes the caller's own copy. A stopped client plan is history.
  const readOnly = client?.archived === true;
  const ownsPlan = client ? true : isNew || canEditLibraryDoc(initial.createdBy, author);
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

  const loadDefaults = async () => {
    let defaults;
    try {
      defaults = await getPlanDefaults(author.uid);
    } catch (error) {
      console.error("Error loading plan defaults:", error);
      showToast({ message: data.defaultsFailed });
      return;
    }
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

  const saveDefaults = async () => {
    try {
      await savePlanDefaults(author.uid, plan.guidelines ?? [], plan.clientMessage?.message);
      showToast({ message: extra.defaultsSaved });
    } catch (error) {
      console.error("Error saving plan defaults:", error);
      showToast({ message: data.defaultsFailed });
    }
  };

  const save = async () => {
    if (saving || readOnly || (ownsPlan && !isDirty)) return;
    setSaving(true);
    const named = { ...plan, name: plan.name.trim() || copy.untitled };
    try {
      if (client) {
        await saveClientPlan(client.clientPlanId, named, author);
        setPlan(named);
        setSavedSnapshot(snapshotOf(named));
        showToast({ message: data.clientPlanSaved(client.clientName) });
      } else if (!ownsPlan) {
        const newPlanId = await savePlan({ ...named, id: undefined }, author);
        setSavedSnapshot(snapshotOf(plan));
        router.replace(`/nutrition/${newPlanId}`);
        showToast({ message: data.copySaved });
      } else {
        const savedId = await savePlan({ ...named, id: planId }, author);
        setPlan(named);
        setSavedSnapshot(snapshotOf(named));
        if (!planId) {
          setPlanId(savedId);
          window.history.replaceState(null, "", `/nutrition/${savedId}`);
        }
        showToast({ message: isNew ? copy.planCreated : copy.changesSaved });
      }
    } catch (error) {
      console.error("Error saving nutrition plan:", error);
      showToast({ message: errorMessage(error, copy.saveFailed) });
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

  useSaveShortcut(() => void save());
  useUnsavedChangesWarning(isDirty && !readOnly, copy.leaveWarning);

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

  const saveMealToLibrary = async (meal: Meal) => {
    try {
      await saveSavedMeal({ ...copyOfMeal(meal), category: guessCategory(meal.name) }, copy.untitledMeal, author);
      showToast({ message: copy.savedToLibrary(meal.name.trim() || copy.untitledMeal) });
    } catch (error) {
      console.error("Error saving meal to the library:", error);
      showToast({ message: errorMessage(error, copy.mealSaveFailed) });
    }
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
  const status = saving
    ? copy.saving
    : readOnly
      ? data.archivedPlanStatus
      : !ownsPlan
        ? data.othersPlanStatus
        : isDirty
          ? copy.unsaved
          : isNew
            ? copy.notSavedYet
            : copy.allSaved;
  const saveLabel = client ? data.saveForClient : !ownsPlan ? data.saveAsMyCopy : isNew ? copy.createPlan : copy.saveChanges;

  return (
    <>
      <div className="w-full p-8">
        <div className="mb-8 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div className="min-w-0 flex-1">
            <Breadcrumbs
              items={
                client
                  ? [
                      { label: data.clients, href: "/clients" },
                      { label: client.clientName, href: `/clients/${client.clientId}?tab=nutrition` },
                      { label: plan.name || copy.untitled },
                    ]
                  : [
                      { label: copy.title, href: "/nutrition" },
                      { label: isNew ? copy.newPlan : plan.name || copy.untitled },
                    ]
              }
            />
            <input
              value={plan.name}
              onChange={(e) => setPlan((p) => ({ ...p, name: e.target.value }))}
              aria-label={copy.planName}
              placeholder={copy.untitled}
              className="w-full max-w-xl bg-transparent py-0.5 text-2xl font-normal tracking-tight sm:text-4xl text-foreground placeholder:text-muted-foreground/70 focus:outline-none"
            />
            <p className="mt-3 max-w-xl text-sm text-muted-foreground">
              {client
                ? readOnly
                  ? data.clientPlanOwnCopy(client.clientName)
                  : data.clientPlanHint(client.clientName)
                : copy.builderHint}
            </p>
            {/* The staff-only note sits under the hint as one quiet line, not a box beside the title. */}
            {!client && (
              <button
                type="button"
                onClick={openNotes}
                className="mt-3 flex max-w-xl items-start gap-2 rounded-md text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <StickyNote className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden />
                <span className="min-w-0">
                  <span className="font-medium text-foreground">{copy.notes}</span>
                  <span className="text-muted-foreground"> · </span>
                  <span className={`line-clamp-1 inline ${plan.notes?.trim() ? "text-foreground" : "text-muted-foreground underline-offset-2 hover:underline"}`}>
                    {plan.notes?.trim() || copy.notesHint}
                  </span>
                </span>
              </button>
            )}
            {readOnly && (
              <p className="mt-3 inline-flex items-center gap-2 rounded-md bg-muted px-3 py-1.5 text-sm text-muted-foreground">
                <Archive className="h-4 w-4" aria-hidden />
                {data.archivedPlanHint}
              </p>
            )}

          </div>

          <div className="flex flex-wrap items-center gap-3 self-start md:shrink-0 md:self-auto">
            <span
              className={`flex items-center gap-1.5 text-sm ${isDirty ? "text-foreground" : "text-muted-foreground"}`}
              aria-live="polite"
            >
              {isDirty && ownsPlan && !readOnly ? (
                <span className="h-2 w-2 rounded-full bg-amber-500" aria-hidden />
              ) : !isNew && !saving && ownsPlan && !readOnly ? (
                <Check className="h-4 w-4" aria-hidden />
              ) : null}
              {status}
            </span>
            {!readOnly && (
              <button
                type="button"
                onClick={() => void save()}
                disabled={(ownsPlan && !isDirty) || saving}
                title={copy.saveShortcut}
                className="inline-flex items-center gap-2 rounded-lg bg-action px-4 py-2.5 text-sm font-medium text-white shadow-sm transition-colors hover:bg-action-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-action-hover"
              >
                {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                {saveLabel}
              </button>
            )}
          </div>
        </div>

        {/* Totals sit beside the meals once there are some; until then the plan uses the full width. */}
        <div className={`grid grid-cols-1 items-start gap-6 ${hasMeals ? "xl:grid-cols-[minmax(0,1fr)_300px]" : ""}`}>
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
                  onSaveToLibrary={() => void saveMealToLibrary(meal)}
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
              onLoadDefaults={() => void loadDefaults()}
              onSaveDefaults={() => void saveDefaults()}
            />
            <SupplementsCard
              supplements={plan.supplements ?? []}
              fromCoach={plan.supplementsFromCoach ?? false}
              onChange={(supplements) => setPlan((p) => ({ ...p, supplements }))}
              onFromCoachChange={(supplementsFromCoach) => setPlan((p) => ({ ...p, supplementsFromCoach }))}
            />
          </div>
          {hasMeals && (
            <div className="space-y-4 xl:sticky xl:top-8">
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
