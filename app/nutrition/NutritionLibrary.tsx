"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Copy, Pencil, Search, Trash2, UserPlus, UtensilsCrossed } from "lucide-react";
import { useSignedInCoach } from "@/lib/auth/AuthProvider";
import { useLocale, useMessages } from "@/lib/i18n/LocaleProvider";
import PageHeader from "../components/PageHeader";
import { buttonVariants } from "@/components/ui/button";
import NutritionTabs from "./components/NutritionTabs";
import RowMenu from "./components/RowMenu";
import Toast, { useToast } from "./components/Toast";
import NutritionDataGate from "./components/NutritionDataGate";
import AssignPlanDialog from "./components/AssignPlanDialog";
import BrowserImportBanner from "./components/BrowserImportBanner";
import { MACRO_META, formatGrams, formatKcal, macrosForMeal, planDays, sumMacros } from "./lib/foods";
import { foodStore, useFoods } from "./lib/foodItems";
import { canEditLibraryDoc } from "./lib/liveCollection";
import { StoredPlan, deletePlan, duplicatePlan, formatUpdated, planStore, restorePlan, usePlans } from "./lib/planStore";

const primaryButtonClass =
  "inline-flex shrink-0 items-center gap-2 rounded-lg bg-action px-4 py-2.5 text-sm font-medium text-white shadow-sm transition-colors hover:bg-action-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

/** The plan templates. Loaded from Firestore (foods too, for the totals); load via next/dynamic with ssr: false. */
export default function NutritionLibrary() {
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
      <NutritionLibraryContent plans={plans.items} />
    </NutritionDataGate>
  );
}

function NutritionLibraryContent({ plans }: { plans: StoredPlan[] }) {
  const router = useRouter();
  const { locale } = useLocale();
  const t = useMessages();
  const copy = t.nutrition;
  const data = t.nutritionData;
  const author = useSignedInCoach();
  const [query, setQuery] = useState("");
  const [assigning, setAssigning] = useState<StoredPlan | null>(null);
  const { toast, show: showToast, dismiss: dismissToast } = useToast();

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return plans
      .filter((p) => !q || p.name.toLowerCase().includes(q))
      .map((p) => {
        // Totals of the first day type (macros column), and each day type's calories for the range.
        const dayKcal = planDays(p).map((d) => sumMacros(d.meals.map(macrosForMeal)).calories);
        return { plan: p, totals: sumMacros(p.meals.map(macrosForMeal)), dayKcal, dayCount: dayKcal.length };
      });
  }, [plans, query]);

  const handleDelete = async (plan: StoredPlan) => {
    try {
      await deletePlan(plan.id);
    } catch (error) {
      console.error("Error deleting nutrition plan:", error);
      showToast({ message: data.deleteFailed });
      return;
    }
    showToast({
      message: copy.deletedNamed(plan.name),
      action: {
        label: copy.undo,
        onClick: () =>
          void restorePlan(plan).catch((error) => {
            console.error("Error restoring nutrition plan:", error);
            showToast({ message: data.restoreFailed });
          }),
      },
    });
  };

  const handleDuplicate = async (plan: StoredPlan) => {
    try {
      await duplicatePlan(plan, copy.copySuffix, author);
      showToast({ message: copy.createdNamed(`${plan.name} (${copy.copySuffix})`) });
    } catch (error) {
      console.error("Error duplicating nutrition plan:", error);
      showToast({ message: copy.saveFailed });
    }
  };

  return (
    <>
      <div className="p-4 sm:p-6 lg:p-8">
        <PageHeader
          title={copy.title}
          description={plans.length === 0 ? copy.emptyLibraryHint : copy.planSummary(plans.length)}
          actions={
            plans.length > 0 && (
              <Link href="/nutrition/builder" className={buttonVariants()}>
                {copy.newPlan}
              </Link>
            )
          }
        />

        <NutritionTabs />
        <BrowserImportBanner />

        {plans.length === 0 ? (
          <div className="flex flex-col items-center px-6 py-16 text-center">
            <div className="flex h-12 w-12 items-center justify-center text-action">
              <UtensilsCrossed className="h-6 w-6" />
            </div>
            <h2 className="mt-4 text-lg font-semibold text-card-foreground">{copy.noneYet}</h2>
            <p className="mt-1 max-w-sm text-sm text-muted-foreground">{copy.noneYetHint}</p>
            <Link href="/nutrition/builder" className={`${primaryButtonClass} mt-6`}>
              {copy.createFirst}
            </Link>
          </div>
        ) : (
          <>
            <div className="relative mb-4 max-w-sm">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                aria-label={copy.searchPlans}
                placeholder={copy.searchPlans}
                className="h-10 w-full rounded-lg border border-border bg-card pl-9 pr-3 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </div>

            <div className="overflow-hidden rounded-xl border border-border bg-card shadow-sm">
              <table className="w-full text-sm">
                <thead className="bg-muted/40">
                  <tr className="text-left text-xs font-medium text-muted-foreground">
                    <th scope="col" className="px-5 py-3 font-medium">{copy.name}</th>
                    <th scope="col" className="px-3 py-3 text-right font-medium">{copy.meals}</th>
                    <th scope="col" className="px-3 py-3 text-right font-medium">{copy.caloriesPerDay}</th>
                    <th scope="col" className="hidden px-3 py-3 font-medium md:table-cell">{copy.macros}</th>
                    <th scope="col" className="hidden px-3 py-3 font-medium lg:table-cell">{copy.lastUpdated}</th>
                    <th scope="col" className="w-12 px-3 py-3"><span className="sr-only">{copy.actions}</span></th>
                  </tr>
                </thead>
                <tbody>
                  {rows.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-5 py-12 text-center text-muted-foreground">
                        {copy.noMatch(query)}{" "}
                        <button
                          type="button"
                          onClick={() => setQuery("")}
                          className="font-medium text-beshaped-dark-green hover:underline"
                        >
                          {copy.clearSearch}
                        </button>
                      </td>
                    </tr>
                  ) : (
                    rows.map(({ plan, totals, dayKcal, dayCount }) => (
                      <tr
                        key={plan.id}
                        onClick={() => router.push(`/nutrition/${plan.id}`)}
                        className="cursor-pointer border-t border-border transition-colors hover:bg-muted/40"
                      >
                        <td className="px-5 py-3">
                          <Link
                            href={`/nutrition/${plan.id}`}
                            onClick={(e) => e.stopPropagation()}
                            className="font-medium text-card-foreground hover:underline focus-visible:underline focus-visible:outline-none"
                          >
                            {plan.name}
                          </Link>
                          {dayCount > 1 && (
                            <p className="text-xs text-muted-foreground">{t.nutritionExtra.dayTypesCount(dayCount)}</p>
                          )}
                          {plan.createdBy !== author.uid && (
                            <p className="text-xs text-muted-foreground">{data.byAnotherCoach}</p>
                          )}
                        </td>
                        <td className="px-3 py-3 text-right tabular-nums text-muted-foreground">{plan.meals.length}</td>
                        <td className="px-3 py-3 text-right tabular-nums font-medium text-card-foreground">
                          {dayCount > 1 && Math.round(Math.max(...dayKcal)) !== Math.round(Math.min(...dayKcal))
                            ? `${formatKcal(Math.min(...dayKcal), locale)}–${formatKcal(Math.max(...dayKcal), locale)}`
                            : formatKcal(totals.calories, locale)}{" "}
                          {copy.kcal}
                        </td>
                        <td className="hidden px-3 py-3 md:table-cell">
                          <div className="flex items-center gap-3 text-xs tabular-nums text-muted-foreground">
                            {MACRO_META.map((m) => (
                              <span key={m.key} className="flex items-center gap-1.5">
                                <span className={`h-2 w-2 rounded-full ${m.dotClass}`} aria-hidden />
                                <span className="sr-only">
                                  {m.key === "protein" ? copy.protein : m.key === "carbs" ? copy.carbs : copy.fat}
                                </span>
                                {formatGrams(totals[m.key], locale)} g
                              </span>
                            ))}
                          </div>
                        </td>
                        <td className="hidden px-3 py-3 text-muted-foreground lg:table-cell">
                          <time
                            dateTime={plan.updatedAt}
                            title={new Date(plan.updatedAt).toLocaleString(locale === "af" ? "af-ZA" : "en-US")}
                          >
                            {formatUpdated(plan.updatedAt, locale, copy.justNow)}
                          </time>
                        </td>
                        <td className="px-3 py-3 text-right" onClick={(e) => e.stopPropagation()}>
                          <RowMenu
                            label={copy.actionsFor(plan.name)}
                            items={[
                              {
                                label: canEditLibraryDoc(plan.createdBy, author) ? copy.edit : data.open,
                                icon: <Pencil className="h-4 w-4" />,
                                onSelect: () => router.push(`/nutrition/${plan.id}`),
                              },
                              {
                                label: data.assignToClient,
                                icon: <UserPlus className="h-4 w-4" />,
                                onSelect: () => setAssigning(plan),
                              },
                              {
                                label: copy.duplicate,
                                icon: <Copy className="h-4 w-4" />,
                                onSelect: () => void handleDuplicate(plan),
                              },
                              ...(canEditLibraryDoc(plan.createdBy, author)
                                ? [
                                    {
                                      label: copy.delete,
                                      icon: <Trash2 className="h-4 w-4" />,
                                      destructive: true,
                                      onSelect: () => void handleDelete(plan),
                                    },
                                  ]
                                : []),
                            ]}
                          />
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {assigning && (
        <AssignPlanDialog
          mode={{ kind: "pickClient", plan: assigning }}
          onClose={() => setAssigning(null)}
          onAssigned={(clientName) => {
            setAssigning(null);
            showToast({ message: data.assignedTo(assigning.name, clientName) });
          }}
        />
      )}
      <Toast toast={toast} onDismiss={dismissToast} />
    </>
  );
}
