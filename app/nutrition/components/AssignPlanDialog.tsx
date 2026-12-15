"use client";

import { useEffect, useId, useMemo, useState } from "react";
import { Loader2, Search } from "lucide-react";
import { useSignedInCoach } from "@/lib/auth/AuthProvider";
import { fetchScopedClients } from "@/lib/coachScope";
import { useLocale, useMessages } from "@/lib/i18n/LocaleProvider";
import { formatKcal, macrosForMeal, planDays, sumMacros } from "../lib/foods";
import { foodStore, useFoods } from "../lib/foodItems";
import { usePlans, type StoredPlan } from "../lib/planStore";
import { assignPlan } from "../lib/clientPlans";
import { useAssignErrorMessage } from "../lib/useAssignErrorMessage";

type Mode =
  /** From the plan library: choose which client gets this plan. */
  | { kind: "pickClient"; plan: StoredPlan }
  /** From a client's page: choose which plan they get. */
  | { kind: "pickPlan"; clientId: string; clientName: string; hasActivePlan: boolean };

interface ClientOption {
  id: string;
  name: string;
}

/**
 * Gives a client a copy of a plan template (clientPlans.assignPlan). The client's current plan, if any, is archived
 * in the same write. Coaches see only their own clients; an admin sees every client.
 */
export default function AssignPlanDialog({
  mode,
  onClose,
  onAssigned,
}: {
  mode: Mode;
  onClose: () => void;
  /** Called with the client's name (pickClient) or the plan's name (pickPlan). */
  onAssigned: (name: string, userNutritionPlanId: string) => void;
}) {
  const id = useId();
  const { locale } = useLocale();
  const t = useMessages();
  const copy = t.nutritionData;
  const author = useSignedInCoach();
  const errorMessage = useAssignErrorMessage();
  const plans = usePlans();
  // Plan totals are worked out from the foods, so the plan list waits for them too.
  const foods = useFoods();
  const [query, setQuery] = useState("");
  const [clients, setClients] = useState<ClientOption[] | null>(null);
  const [clientsFailed, setClientsFailed] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !busy && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, busy]);

  useEffect(() => {
    if (mode.kind !== "pickClient") return;
    let cancelled = false;
    fetchScopedClients({ uid: author.uid, role: author.role })
      .then((docs) => {
        if (cancelled) return;
        setClients(
          docs
            .map((d) => ({ id: d.id, name: String(d.get("displayName") || d.get("email") || d.id) }))
            .sort((a, b) => a.name.localeCompare(b.name))
        );
      })
      .catch((err) => {
        console.error("Error loading clients:", err);
        if (!cancelled) setClientsFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [mode.kind, author.uid, author.role]);

  const q = query.trim().toLowerCase();
  const options = useMemo(() => {
    if (mode.kind === "pickClient") {
      return (clients ?? []).filter((c) => !q || c.name.toLowerCase().includes(q)).map((c) => ({ id: c.id, name: c.name, detail: "" }));
    }
    // Totals come from the foods: nothing to show until they're loaded.
    if (foods.status !== "ready") return [];
    return plans.items
      .filter((p) => !q || p.name.toLowerCase().includes(q))
      .map((p) => {
        const kcal = planDays(p).map((d) => sumMacros(d.meals.map(macrosForMeal)).calories);
        const low = Math.min(...kcal);
        const high = Math.max(...kcal);
        const detail =
          Math.round(low) === Math.round(high)
            ? `${formatKcal(low, locale)} ${t.nutrition.kcal}`
            : `${formatKcal(low, locale)}–${formatKcal(high, locale)} ${t.nutrition.kcal}`;
        return { id: p.id, name: p.name, detail };
      });
  }, [mode.kind, clients, plans.items, foods.status, q, locale, t]);

  const loading =
    mode.kind === "pickClient"
      ? clients === null && !clientsFailed
      : plans.status === "loading" || foods.status === "loading";
  const loadFailed = mode.kind === "pickClient" ? clientsFailed : plans.status === "error" || foods.status === "error";

  const confirm = async () => {
    if (!selected || busy) return;
    setBusy(true);
    setError(null);
    try {
      await foodStore.ready();
      if (mode.kind === "pickClient") {
        const client = clients?.find((c) => c.id === selected);
        const newId = await assignPlan({ plan: mode.plan, sourcePlanId: mode.plan.id, userId: selected, author });
        onAssigned(client?.name ?? selected, newId);
      } else {
        const plan = plans.items.find((p) => p.id === selected);
        if (!plan) return;
        const newId = await assignPlan({ plan, sourcePlanId: plan.id, userId: mode.clientId, author });
        onAssigned(plan.name, newId);
      }
    } catch (err) {
      console.error("Error assigning nutrition plan:", err);
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  const title = mode.kind === "pickClient" ? copy.assignPlanTo(mode.plan.name) : copy.choosePlanFor(mode.clientName);
  const hint =
    mode.kind === "pickClient" ? copy.assignReplacesHint : mode.hasActivePlan ? copy.assignReplacesCurrent : copy.assignCopyHint;

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4" onClick={() => !busy && onClose()}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-title`}
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[85vh] w-full max-w-lg flex-col rounded-xl border border-border bg-card shadow-2xl"
      >
        <div className="border-b border-border px-6 py-4">
          <h2 id={`${id}-title`} className="text-lg font-semibold text-card-foreground">
            {title}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">{hint}</p>
        </div>

        <div className="px-6 pt-4">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              type="search"
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label={mode.kind === "pickClient" ? copy.searchClients : t.nutrition.searchPlans}
              placeholder={mode.kind === "pickClient" ? copy.searchClients : t.nutrition.searchPlans}
              className="h-10 w-full rounded-lg border border-border bg-card pl-9 pr-3 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            />
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-3">
          {loading ? (
            <p className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> {copy.loading}
            </p>
          ) : loadFailed ? (
            <p role="alert" className="py-6 text-sm text-destructive">{copy.loadFailed}</p>
          ) : options.length === 0 ? (
            <p className="py-6 text-sm text-muted-foreground">
              {q ? t.nutrition.noMatch(query) : mode.kind === "pickClient" ? copy.noClients : t.nutrition.noneYet}
            </p>
          ) : (
            <ul role="listbox" aria-label={title} className="space-y-1">
              {options.map((o) => (
                <li key={o.id} role="option" aria-selected={selected === o.id}>
                  <button
                    type="button"
                    onClick={() => setSelected(o.id)}
                    className={`flex w-full items-center justify-between gap-3 rounded-lg border px-3 py-2.5 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                      selected === o.id
                        ? "border-beshaped-dark-green bg-beshaped-green/10 text-card-foreground"
                        : "border-transparent text-card-foreground hover:bg-muted"
                    }`}
                  >
                    <span className="truncate font-medium">{o.name}</span>
                    {o.detail && <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{o.detail}</span>}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {error && (
          <p role="alert" className="px-6 pb-2 text-sm text-destructive">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-3 border-t border-border px-6 py-4">
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="h-10 rounded-lg border border-border bg-card px-4 text-sm font-medium text-card-foreground shadow-sm transition-colors hover:bg-muted disabled:opacity-60"
          >
            {t.nutritionExtra.cancel}
          </button>
          <button
            type="button"
            onClick={() => void confirm()}
            disabled={!selected || busy}
            className="inline-flex h-10 items-center gap-2 rounded-lg bg-action px-4 text-sm font-medium text-white shadow-sm transition-colors hover:bg-action-hover disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}
            {copy.assign}
          </button>
        </div>
      </div>
    </div>
  );
}
