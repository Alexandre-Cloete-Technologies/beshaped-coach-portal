"use client";

import { useMemo, useState } from "react";
import { Apple, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { useLocale, useMessages } from "@/lib/i18n/LocaleProvider";
import PageHeader from "../components/PageHeader";
import { Button } from "@/components/ui/button";
import NutritionTabs from "./components/NutritionTabs";
import RowMenu from "./components/RowMenu";
import Toast, { useToast } from "./components/Toast";
import CustomFoodDialog from "./components/CustomFoodDialog";
import { FOODS, type Food, foodName, formatGrams, formatKcal } from "./lib/foods";
import { setCustomFoodArchived, type CustomFood } from "./lib/customFoods";
import { useCustomFoods } from "./lib/useCustomFoods";

/**
 * The Foods tab: the coach's own foods (add, edit, delete), and the built-in list for reference. Meals in plans
 * and the meal library are built from both.
 */
export default function FoodsLibrary() {
  const { locale } = useLocale();
  const t = useMessages();
  const copy = t.nutrition;
  const extra = t.nutritionExtra;
  const custom = useCustomFoods();
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<CustomFood | "new" | null>(null);
  const { toast, show: showToast, dismiss: dismissToast } = useToast();

  const matches = (f: Food) => {
    const q = query.trim().toLowerCase();
    return !q || [f.name, f.nameAf, t.foodCategory[f.category]].some((v) => v.toLowerCase().includes(q));
  };
  const myFoods = useMemo(
    () => custom.filter((f) => !f.archived && matches(f)).sort((a, b) => a.name.localeCompare(b.name)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [custom, query, t]
  );
  const builtIn = useMemo(
    () => FOODS.filter(matches).sort((a, b) => foodName(a, locale).localeCompare(foodName(b, locale))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [query, locale, t]
  );
  const activeCount = custom.filter((f) => !f.archived).length;

  const handleDelete = (food: CustomFood) => {
    setCustomFoodArchived(food.id, true);
    showToast({
      message: extra.foodDeleted(food.name),
      action: { label: copy.undo, onClick: () => setCustomFoodArchived(food.id, false) },
    });
  };

  return (
    <>
      <div className="p-8">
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

        <h2 className="mb-3 text-lg font-semibold text-card-foreground">{extra.myFoods}</h2>
        {activeCount === 0 ? (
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
          <FoodTable
            foods={myFoods}
            emptyText={copy.noFoodsMatch(query)}
            renderActions={(food) => (
              <RowMenu
                label={copy.actionsFor(food.name)}
                items={[
                  {
                    label: copy.edit,
                    icon: <Pencil className="h-4 w-4" />,
                    onSelect: () => setEditing(food as CustomFood),
                  },
                  {
                    label: copy.delete,
                    icon: <Trash2 className="h-4 w-4" />,
                    destructive: true,
                    onSelect: () => handleDelete(food as CustomFood),
                  },
                ]}
              />
            )}
            className="mb-10"
          />
        )}

        <h2 className="mb-3 text-lg font-semibold text-card-foreground">{extra.builtInFoods(FOODS.length)}</h2>
        <FoodTable foods={builtIn} emptyText={copy.noFoodsMatch(query)} />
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
