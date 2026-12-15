"use client";

import { useMemo, useState } from "react";
import { useSignedInCoach } from "@/lib/auth/AuthProvider";
import { Apple, Download, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { useLocale, useMessages } from "@/lib/i18n/LocaleProvider";
import PageHeader from "../components/PageHeader";
import { Button } from "@/components/ui/button";
import NutritionTabs from "./components/NutritionTabs";
import RowMenu from "./components/RowMenu";
import Toast, { useToast } from "./components/Toast";
import CustomFoodDialog from "./components/CustomFoodDialog";
import NutritionDataGate from "./components/NutritionDataGate";
import { type Food, foodName, formatGrams, formatKcal } from "./lib/foods";
import { canEditFood, foodStore, setFoodArchived, useFoods } from "./lib/foodItems";
import { countMissingSystemFoods, loadSystemFoods } from "./lib/systemFoods";

/**
 * The Foods tab: every food in the system. Coach foods (added by any coach) come first, then the shared system
 * list. The author of a coach food, or an admin, can edit and delete it; system foods only admins. Deleting only
 * archives, so plans and meals that use the food keep their numbers.
 */
export default function FoodsLibrary() {
  const foods = useFoods();
  return (
    <NutritionDataGate snapshots={[foods]} onRetry={() => void foodStore.ready()}>
      <FoodsLibraryContent foods={foods.items} />
    </NutritionDataGate>
  );
}

function FoodsLibraryContent({ foods }: { foods: Food[] }) {
  const { locale } = useLocale();
  const t = useMessages();
  const copy = t.nutrition;
  const extra = t.nutritionExtra;
  const data = t.nutritionData;
  const author = useSignedInCoach();
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<Food | "new" | null>(null);
  const { toast, show: showToast, dismiss: dismissToast } = useToast();

  const matches = (f: Food) => {
    const q = query.trim().toLowerCase();
    return !q || [f.name, f.nameAf ?? "", t.foodCategory[f.category]].some((v) => v.toLowerCase().includes(q));
  };
  const active = foods.filter((f) => !f.archived);
  const coachFoods = useMemo(
    () => active.filter((f) => f.source === "coach" && matches(f)).sort((a, b) => a.name.localeCompare(b.name)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [foods, query, t]
  );
  const systemFoods = useMemo(
    () =>
      active
        .filter((f) => f.source === "system" && matches(f))
        .sort((a, b) => foodName(a, locale).localeCompare(foodName(b, locale))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [foods, query, locale, t]
  );
  const coachCount = active.filter((f) => f.source === "coach").length;
  const systemCount = active.length - coachCount;

  // Only an admin may add built-in foods, so only admins see the notice and button.
  const missingSystemFoods = author.role === "admin" ? countMissingSystemFoods(foods) : 0;
  const [loadingList, setLoadingList] = useState(false);
  const handleLoadList = async () => {
    setLoadingList(true);
    try {
      showToast({ message: data.systemFoodsLoaded(await loadSystemFoods(author)) });
    } catch (error) {
      console.error("Error loading the built-in food list:", error);
      showToast({ message: data.systemFoodsFailed });
    } finally {
      setLoadingList(false);
    }
  };

  const setArchived = async (food: Food, archived: boolean) => {
    try {
      await setFoodArchived(food.id, archived);
      return true;
    } catch (error) {
      console.error("Error archiving food:", error);
      showToast({ message: data.foodSaveFailed });
      return false;
    }
  };

  const handleDelete = async (food: Food) => {
    if (!(await setArchived(food, true))) return;
    showToast({
      message: extra.foodDeleted(food.name),
      action: { label: copy.undo, onClick: () => void setArchived(food, false) },
    });
  };

  const actionsFor = (food: Food) =>
    canEditFood(food, author) ? (
      <RowMenu
        label={copy.actionsFor(food.name)}
        items={[
          {
            label: copy.edit,
            icon: <Pencil className="h-4 w-4" />,
            onSelect: () => setEditing(food),
          },
          {
            label: copy.delete,
            icon: <Trash2 className="h-4 w-4" />,
            destructive: true,
            onSelect: () => void handleDelete(food),
          },
        ]}
      />
    ) : null;

  return (
    <>
      <div className="p-4 sm:p-6 lg:p-8">
        <PageHeader
          title={copy.title}
          description={extra.foodsHint}
          actions={
            <Button onClick={() => setEditing("new")}>
              <Plus />
              {extra.newFood}
            </Button>
          }
        />
        <NutritionTabs />

        <div className="relative mb-6 w-full max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label={copy.searchFoods}
            placeholder={copy.searchFoodsPlaceholder}
            className="h-10 w-full rounded-lg border border-border bg-card pl-9 pr-3 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
          />
        </div>

        <h2 className="mb-3 text-lg font-semibold text-card-foreground">{data.coachFoods(coachCount)}</h2>
        {coachCount === 0 ? (
          <div className="mb-10 flex flex-col items-center px-6 py-10 text-center">
            <div className="flex h-12 w-12 items-center justify-center text-action">
              <Apple className="h-6 w-6" />
            </div>
            <h3 className="mt-3 text-base font-semibold text-card-foreground">{extra.noCustomFoods}</h3>
            <p className="mt-1 max-w-md text-sm text-muted-foreground">{extra.noCustomFoodsHint}</p>
            <Button className="mt-5" onClick={() => setEditing("new")}>
              <Plus />
              {extra.newFood}
            </Button>
          </div>
        ) : (
          <FoodTable foods={coachFoods} emptyText={copy.noFoodsMatch(query)} renderActions={actionsFor} className="mb-10" />
        )}

        <h2 className="mb-3 text-lg font-semibold text-card-foreground">{extra.builtInFoods(systemCount)}</h2>
        {(missingSystemFoods > 0 || loadingList) && (
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card px-5 py-4 shadow-sm">
            <p className="text-sm text-muted-foreground">{data.systemFoodsMissing(missingSystemFoods)}</p>
            <Button onClick={() => void handleLoadList()} disabled={loadingList}>
              <Download />
              {loadingList ? data.loadingSystemFoods : data.loadSystemFoods}
            </Button>
          </div>
        )}
        <FoodTable
          foods={systemFoods}
          emptyText={systemCount === 0 ? data.noSystemFoods : copy.noFoodsMatch(query)}
          renderActions={author.role === "admin" ? actionsFor : undefined}
        />
      </div>

      {editing && (
        <CustomFoodDialog
          food={editing === "new" ? undefined : editing}
          initialName={editing === "new" ? query.trim() : undefined}
          onClose={() => setEditing(null)}
          onSaved={(food) => {
            setEditing(null);
            showToast({ message: extra.foodSaved(food.name) });
          }}
        />
      )}
      <Toast toast={toast} onDismiss={dismissToast} />
    </>
  );
}

function FoodTable({
  foods,
  emptyText,
  renderActions,
  className,
}: {
  foods: Food[];
  emptyText: string;
  renderActions?: (food: Food) => React.ReactNode;
  className?: string;
}) {
  const { locale } = useLocale();
  const t = useMessages();
  const copy = t.nutrition;
  const extra = t.nutritionExtra;
  const cols = renderActions ? 7 : 6;

  return (
    <div className={`overflow-hidden rounded-xl border border-border bg-card shadow-sm ${className ?? ""}`}>
      <table className="w-full text-sm">
        <thead className="bg-muted/40">
          <tr className="text-left text-xs font-medium text-muted-foreground">
            <th scope="col" className="px-5 py-3 font-medium">{copy.name}</th>
            <th scope="col" className="hidden px-3 py-3 font-medium sm:table-cell">{extra.category}</th>
            <th scope="col" className="px-3 py-3 text-right font-medium">{copy.calories}</th>
            <th scope="col" className="hidden px-3 py-3 text-right font-medium md:table-cell">{copy.protein}</th>
            <th scope="col" className="hidden px-3 py-3 text-right font-medium md:table-cell">{copy.carbs}</th>
            <th scope="col" className="hidden px-3 py-3 text-right font-medium md:table-cell">{copy.fat}</th>
            {renderActions && <th scope="col" className="w-12 px-3 py-3"><span className="sr-only">{copy.actions}</span></th>}
          </tr>
        </thead>
        <tbody>
          {foods.length === 0 ? (
            <tr>
              <td colSpan={cols} className="px-5 py-8 text-center text-muted-foreground">
                {emptyText}
              </td>
            </tr>
          ) : (
            foods.map((food) => (
              <tr key={food.id} className="border-t border-border">
                <td className="px-5 py-3">
                  <p className="font-medium text-card-foreground">{foodName(food, locale)}</p>
                  {food.gramsPerPiece ? (
                    <p className="text-xs text-muted-foreground">
                      {extra.serving}: {formatGrams(food.gramsPerPiece, locale)} g
                    </p>
                  ) : null}
                </td>
                <td className="hidden px-3 py-3 text-muted-foreground sm:table-cell">{t.foodCategory[food.category]}</td>
                <td className="px-3 py-3 text-right tabular-nums text-card-foreground">
                  {formatKcal(food.per100g.calories, locale)}{" "}
                  <span className="text-xs text-muted-foreground">{copy.per100g}</span>
                </td>
                <td className="hidden px-3 py-3 text-right tabular-nums text-muted-foreground md:table-cell">
                  {formatGrams(food.per100g.protein, locale)} g
                </td>
                <td className="hidden px-3 py-3 text-right tabular-nums text-muted-foreground md:table-cell">
                  {formatGrams(food.per100g.carbs, locale)} g
                </td>
                <td className="hidden px-3 py-3 text-right tabular-nums text-muted-foreground md:table-cell">
                  {formatGrams(food.per100g.fat, locale)} g
                </td>
                {renderActions && <td className="px-3 py-3 text-right">{renderActions(food)}</td>}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}
