"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Archive, ChevronDown, Loader2, Pencil, Plus, Repeat, Salad } from "lucide-react";
import { useLocale, useMessages } from "@/lib/i18n/LocaleProvider";
import AssignPlanDialog from "@/app/nutrition/components/AssignPlanDialog";
import Toast, { useToast } from "@/app/nutrition/components/Toast";
import { formatKcal } from "@/app/nutrition/lib/foods";
import {
  archiveClientPlan,
  dayLogShare,
  entryCount,
  fetchClientPlans,
  fetchDayLogs,
  type ClientPlan,
  type ClientPlanDay,
  type DayLog,
} from "@/app/nutrition/lib/clientPlans";

/** Local calendar day as YYYY-MM-DD, the same key the app writes into nutritionDayLogs.date. */
function dateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

const ADHERENCE_DAYS = 7;

/** What the day type plans in kcal: its target when set, else the sum of each line's first option. */
function plannedKcal(day: ClientPlanDay): number {
  if (day.goals?.calories) return day.goals.calories;
  return day.meals.reduce((sum, meal) => sum + meal.entries.reduce((s, e) => s + (e.options[0]?.macros.calories ?? 0), 0), 0);
}

type Load =
  | { state: "loading" }
  | { state: "error" }
  | { state: "ready"; plans: ClientPlan[]; logs: DayLog[] };

/**
 * The client's nutrition plan on their page: the plan they follow now (assign, edit, replace, stop), how much of it
 * they ticked off in the last week (nutritionDayLogs, written by the app), and the plans they had before.
 */
export default function ClientNutritionPlan({ clientId, clientName }: { clientId: string; clientName: string }) {
  const { locale } = useLocale();
  const t = useMessages();
  const copy = t.nutritionData;
  const { toast, show: showToast, dismiss: dismissToast } = useToast();
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [dialogOpen, setDialogOpen] = useState(false);
  const [confirmStop, setConfirmStop] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const reload = useCallback(() => setReloadKey((n) => n + 1), []);

  const days = useMemo(() => {
    const today = new Date();
    return Array.from({ length: ADHERENCE_DAYS }, (_, i) => {
      const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - (ADHERENCE_DAYS - 1 - i));
      return { date: d, key: dateKey(d) };
    });
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.all([fetchClientPlans(clientId), fetchDayLogs(clientId, days[0].key, days[days.length - 1].key)])
      .then(([plans, logs]) => {
        if (!cancelled) setLoad({ state: "ready", plans, logs });
      })
      .catch((error) => {
        console.error("Error loading the client's nutrition plan:", error);
        if (!cancelled) setLoad({ state: "error" });
      });
    return () => {
      cancelled = true;
    };
  }, [clientId, days, reloadKey]);

  const dateFormat = useMemo(
    () => new Intl.DateTimeFormat(locale === "af" ? "af-ZA" : "en-ZA", { day: "numeric", month: "short", year: "numeric" }),
    [locale]
  );
  const weekdayFormat = useMemo(
    () => new Intl.DateTimeFormat(locale === "af" ? "af-ZA" : "en-ZA", { weekday: "short" }),
    [locale]
  );
  const formatDate = (iso: string) => (iso ? dateFormat.format(new Date(iso)) : "");

  const active = load.state === "ready" ? load.plans.find((p) => p.status === "active") : undefined;
  const history = load.state === "ready" ? load.plans.filter((p) => p.status !== "active") : [];

  const stopPlan = async () => {
    if (!active) return;
    setStopping(true);
    try {
      await archiveClientPlan(active.id);
      setConfirmStop(false);
      showToast({ message: copy.planStopped(active.name) });
      reload();
    } catch (error) {
      console.error("Error stopping the nutrition plan:", error);
      showToast({ message: copy.stopFailed });
    } finally {
      setStopping(false);
    }
  };

  const secondaryButton =
    "inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-sm font-medium text-card-foreground shadow-sm transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60";

  return (
    <>
      <section className="rounded-xl border border-border bg-card p-5 shadow-sm" aria-labelledby="client-plan-title">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <h2 id="client-plan-title" className="text-lg font-semibold text-foreground">
              {copy.nutritionPlan}
            </h2>
            {active ? (
              <p className="mt-0.5 text-sm text-muted-foreground">
                <span className="font-medium text-foreground">{active.name}</span>
                {" · "}
                {copy.assignedOn(formatDate(active.assignedAt))}
              </p>
            ) : (
              load.state === "ready" && <p className="mt-0.5 text-sm text-muted-foreground">{copy.noPlanYet(clientName)}</p>
            )}
          </div>
          {load.state === "ready" && (
            <div className="flex shrink-0 flex-wrap gap-2">
              {active ? (
                <>
                  <Link href={`/nutrition/client-plans/${active.id}`} className={secondaryButton}>
                    <Pencil className="h-4 w-4" aria-hidden />
                    {copy.editPlan}
                  </Link>
                  <button type="button" onClick={() => setDialogOpen(true)} className={secondaryButton}>
                    <Repeat className="h-4 w-4" aria-hidden />
                    {copy.replacePlan}
                  </button>
                  <button type="button" onClick={() => setConfirmStop(true)} className={secondaryButton}>
                    <Archive className="h-4 w-4" aria-hidden />
                    {copy.stopPlan}
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => setDialogOpen(true)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-action px-3 text-sm font-medium text-white shadow-sm transition-colors hover:bg-action-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Plus className="h-4 w-4" aria-hidden />
                  {copy.assignAPlan}
                </button>
              )}
            </div>
          )}
        </div>

        {load.state === "loading" && (
          <p className="mt-4 flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> {copy.loading}
          </p>
        )}
        {load.state === "error" && (
          <div role="alert" className="mt-4 flex items-center justify-between gap-3 text-sm text-destructive">
            <span>{copy.clientPlanLoadFailed}</span>
            <button type="button" onClick={reload} className={secondaryButton}>
              {copy.retry}
            </button>
          </div>
        )}

        {confirmStop && active && (
          <div className="mt-4 flex flex-col gap-3 rounded-lg border border-border bg-muted/40 p-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-foreground">{copy.stopPlanConfirm(clientName)}</p>
            <div className="flex shrink-0 gap-2">
              <button type="button" disabled={stopping} onClick={() => setConfirmStop(false)} className={secondaryButton}>
                {t.nutritionExtra.cancel}
              </button>
              <button
                type="button"
                disabled={stopping}
                onClick={() => void stopPlan()}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-destructive px-3 text-sm font-medium text-white shadow-sm transition-colors hover:bg-destructive/90 disabled:opacity-60"
              >
                {stopping && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
                {copy.stopPlan}
              </button>
            </div>
          </div>
        )}

        {active && (
          <>
            <ul className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {active.days.map((day) => (
                <li key={day.id} className="rounded-lg border border-border px-3 py-2.5">
                  <p className="text-sm font-medium text-card-foreground">{day.name.trim() || t.nutritionExtra.everyDay}</p>
                  <p className="mt-0.5 text-xs tabular-nums text-muted-foreground">
                    {copy.dayTypeSummary(
                      `${formatKcal(plannedKcal(day), locale)} ${t.nutrition.kcal}`,
                      day.meals.length,
                      entryCount(day)
                    )}
                  </p>
                </li>
              ))}
            </ul>

            <div className="mt-5">
              <h3 className="text-sm font-medium text-foreground">{copy.lastSevenDays}</h3>
              <p className="text-xs text-muted-foreground">{copy.adherenceHint}</p>
              <ol className="mt-3 grid grid-cols-7 gap-2">
                {days.map(({ date, key }) => {
                  const log = load.state === "ready" ? load.logs.find((l) => l.date === key) : undefined;
                  const share = log ? dayLogShare(log, active) : 0;
                  const percent = Math.round(share * 100);
                  const label = log
                    ? copy.dayAdherence(
                        dateFormat.format(date),
                        percent,
                        `${formatKcal(log.eatenMacros.calories, locale)} ${t.nutrition.kcal}`
                      )
                    : copy.dayNotLogged(dateFormat.format(date));
                  return (
                    <li key={key} className="flex flex-col items-center gap-1.5" title={label} aria-label={label}>
                      <div className="relative h-16 w-full max-w-10 overflow-hidden rounded-md bg-muted">
                        {log && (
                          <div
                            className={`absolute inset-x-0 bottom-0 rounded-md ${
                              percent > 110 ? "bg-amber-500" : "bg-beshaped-dark-green"
                            }`}
                            style={{ height: `${Math.min(100, Math.max(4, percent))}%` }}
                          />
                        )}
                      </div>
                      <span className="text-xs tabular-nums text-muted-foreground">{log ? `${percent}%` : "–"}</span>
                      <span className="text-[11px] uppercase tracking-wide text-muted-foreground">
                        {weekdayFormat.format(date)}
                      </span>
                    </li>
                  );
                })}
              </ol>
            </div>
          </>
        )}

        {load.state === "ready" && !active && load.plans.length === 0 && (
          <div className="mt-4 flex items-center gap-3 rounded-lg border border-dashed border-border px-4 py-5 text-sm text-muted-foreground">
            <Salad className="h-5 w-5 shrink-0 text-beshaped-dark-green" aria-hidden />
            {copy.assignHint}
          </div>
        )}

        {history.length > 0 && (
          <div className="mt-5 border-t border-border pt-4">
            <button
              type="button"
              onClick={() => setHistoryOpen((o) => !o)}
              aria-expanded={historyOpen}
              className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
            >
              <ChevronDown className={`h-4 w-4 transition-transform ${historyOpen ? "rotate-180" : ""}`} aria-hidden />
              {copy.previousPlans(history.length)}
            </button>
            {historyOpen && (
              <ul className="mt-2 divide-y divide-border">
                {history.map((plan) => (
                  <li key={plan.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                    <span className="min-w-0 truncate text-card-foreground">{plan.name}</span>
                    <span className="flex shrink-0 items-center gap-3">
                      <span className="text-xs text-muted-foreground">{copy.assignedOn(formatDate(plan.assignedAt))}</span>
                      <Link
                        href={`/nutrition/client-plans/${plan.id}`}
                        className="text-sm font-medium text-beshaped-dark-green hover:underline"
                      >
                        {copy.view}
                      </Link>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </section>

      {dialogOpen && (
        <AssignPlanDialog
          mode={{ kind: "pickPlan", clientId, clientName, hasActivePlan: Boolean(active) }}
          onClose={() => setDialogOpen(false)}
          onAssigned={(planName) => {
            setDialogOpen(false);
            showToast({ message: copy.assignedTo(planName, clientName) });
            reload();
          }}
        />
      )}
      <Toast toast={toast} onDismiss={dismissToast} />
    </>
  );
}
