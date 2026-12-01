"use client";

import { useId, useState } from "react";
import { ArrowLeftRight, BookmarkPlus, Clock, Plus, StickyNote, Trash2, X } from "lucide-react";
import { useLocale, useMessages } from "@/lib/i18n/LocaleProvider";
import FoodPicker from "./FoodPicker";
import {
  Food,
  FoodOption,
  Meal,
  MealItem,
  AmountMode,
  amountForGrams,
  amountModesFor,
  foodName,
  formatGrams,
  formatKcal,
  getFood,
  gramsForAmount,
  itemAmount,
  itemAmountMax,
  itemMode,
  macroRangeForMeals,
  macroRangeForOption,
  macrosForMeal,
  newId,
  parseAmountText,
  roundedAmount,
} from "../lib/foods";

interface MealCardProps {
  meal: Meal;
  onChange: (meal: Meal) => void;
  /** Omit to hide the delete button, e.g. when the card is the whole saved meal. */
  onDelete?: () => void;
  /** Shows a button that copies this meal into the saved meals library. */
  onSaveToLibrary?: () => void;
}

const DEFAULT_GRAMS = 100;

type PickerTarget = { kind: "add" } | { kind: "alternative"; itemId: string };

/** "310" or "310–420" for a value that may be a range. */
function rangeText(min: number, max: number, format: (n: number) => string) {
  return Math.abs(max - min) < 0.5 ? format(min) : `${format(min)}–${format(max)}`;
}

export default function MealCard({ meal, onChange, onDelete, onSaveToLibrary }: MealCardProps) {
  const { locale } = useLocale();
  const t = useMessages();
  const copy = t.nutrition;
  const extra = t.nutritionExtra;
  const timingListId = useId();
  const [picker, setPicker] = useState<PickerTarget | null>(null);
  const [focusOptionId, setFocusOptionId] = useState<string | null>(null);
  const totals = macrosForMeal(meal);
  const range = macroRangeForMeals([meal]);
  const hasAlternatives = meal.items.some((it) => it.alternatives?.length);

  const updateItem = (itemId: string, patch: Partial<MealItem>) =>
    onChange({ ...meal, items: meal.items.map((it) => (it.id === itemId ? { ...it, ...patch } : it)) });

  /** Changes the main food of a line (altId null) or one of its alternatives. */
  const updateOption = (itemId: string, altId: string | null, patch: Partial<FoodOption>) => {
    if (altId === null) return updateItem(itemId, patch);
    const item = meal.items.find((it) => it.id === itemId);
    if (!item) return;
    updateItem(itemId, {
      alternatives: (item.alternatives ?? []).map((a) => (a.id === altId ? { ...a, ...patch } : a)),
    });
  };

  const removeItem = (itemId: string) => onChange({ ...meal, items: meal.items.filter((it) => it.id !== itemId) });

  const removeAlternative = (itemId: string, altId: string) => {
    const item = meal.items.find((it) => it.id === itemId);
    if (!item) return;
    updateItem(itemId, { alternatives: (item.alternatives ?? []).filter((a) => a.id !== altId) });
  };

  const pickFood = (food: Food) => {
    if (picker?.kind === "alternative") {
      const item = meal.items.find((it) => it.id === picker.itemId);
      if (item) {
        // Start the alternative at the same weight as the main food, so portions are comparable.
        const option: FoodOption = { id: newId(), foodId: food.id, grams: item.grams || DEFAULT_GRAMS };
        updateItem(item.id, { alternatives: [...(item.alternatives ?? []), option] });
        setFocusOptionId(option.id);
      }
    } else {
      const item: MealItem = { id: newId(), foodId: food.id, grams: DEFAULT_GRAMS };
      onChange({ ...meal, items: [...meal.items, item] });
      setFocusOptionId(item.id);
    }
    setPicker(null);
  };

  const modeLabel = (next: AmountMode) => {
    if (next === "grams") return copy.unitGrams;
    if (next === "cups") return copy.unitCups;
    if (next === "ml") return copy.unitMl;
    if (next === "pieces") return copy.unitServings;
    if (next === "protein") return copy.protein;
    if (next === "carbs") return copy.carbs;
    return copy.fat;
  };

  const renderOption = (item: MealItem, option: FoodOption, isAlternative: boolean) => {
    const food = getFood(option.foodId);
    const label = food ? foodName(food, locale) : copy.unknownFood;
    const mode = itemMode(option);
    const amount = itemAmount(option);
    const amountMax = itemAmountMax(option);
    const modes = food ? amountModesFor(food) : (["grams"] as AmountMode[]);
    const altId = isAlternative ? option.id : null;

    const setAmount = (nextAmount: number, nextMax: number | undefined, nextMode = mode) => {
      const grams = food ? gramsForAmount(food, nextMode, nextAmount) : nextMode === "grams" ? nextAmount : 0;
      const gramsMax =
        nextMax != null ? (food ? gramsForAmount(food, nextMode, nextMax) : nextMode === "grams" ? nextMax : 0) : undefined;
      updateOption(item.id, altId, { amountMode: nextMode, amount: nextAmount, amountMax: nextMax, grams, gramsMax });
    };

    const { min, max } = macroRangeForOption(option);
    const kcal = rangeText(min.calories, max.calories, (n) => formatKcal(n, locale));
    const grams = (key: "protein" | "carbs" | "fat") =>
      `${rangeText(min[key], max[key], (n) => formatGrams(n, locale))} g`;
    const weightNote =
      mode !== "grams" || option.gramsMax != null
        ? copy.aboutGrams(rangeText(option.grams, option.gramsMax ?? option.grams, (n) => formatGrams(n, locale)))
        : null;

    return (
      <tr key={option.id} className={isAlternative ? "bg-muted/20" : "border-t border-border/60"}>
        <td className={isAlternative ? "py-2 pl-10 pr-3" : "px-5 py-2"}>
          {isAlternative && (
            <span className="mr-2 text-xs font-medium uppercase tracking-wider text-muted-foreground">{extra.or}</span>
          )}
          <span className={isAlternative ? "text-card-foreground" : "font-medium text-card-foreground"}>{label}</span>
        </td>
        <td className="px-3 py-2">
          <div className="flex items-center gap-1">
            <AmountInput
              amount={amount}
              amountMax={amountMax}
              autoFocus={option.id === focusOptionId}
              ariaLabel={`${copy.amountOf(food ? foodName(food, locale) : copy.foodFallback)} (${modeLabel(mode)})`}
              hint={extra.rangeHint}
              onChange={(a, m) => setAmount(a, m)}
            />
            <select
              value={mode}
              onChange={(e) => {
                const nextMode = e.target.value as AmountMode;
                const nextAmount = food ? roundedAmount(amountForGrams(food, nextMode, option.grams)) : amount;
                const nextMax =
                  option.gramsMax != null && food ? roundedAmount(amountForGrams(food, nextMode, option.gramsMax)) : undefined;
                setAmount(nextAmount, nextMax, nextMode);
              }}
              aria-label={copy.amount}
              className="h-8 min-w-0 flex-1 rounded-md border border-border bg-card px-1 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            >
              {modes.map((m) => (
                <option key={m} value={m}>
                  {modeLabel(m)}
                </option>
              ))}
            </select>
          </div>
          {weightNote && <p className="mt-1 text-xs tabular-nums text-muted-foreground">{weightNote}</p>}
        </td>
        <td className="px-3 py-2 text-right tabular-nums text-card-foreground">{kcal}</td>
        <td className="px-3 py-2 text-right tabular-nums text-muted-foreground">{grams("protein")}</td>
        <td className="px-3 py-2 text-right tabular-nums text-muted-foreground">{grams("carbs")}</td>
        <td className="px-3 py-2 text-right tabular-nums text-muted-foreground">{grams("fat")}</td>
        <td className="px-3 py-2 text-right">
          <div className="flex items-center justify-end gap-0.5">
            {!isAlternative && (
              <button
                type="button"
                onClick={() => setPicker({ kind: "alternative", itemId: item.id })}
                aria-label={extra.alternativeTo(label)}
                title={extra.addAlternative}
                className="rounded-md p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <ArrowLeftRight className="h-4 w-4" />
              </button>
            )}
            <button
              type="button"
              onClick={() => (isAlternative ? removeAlternative(item.id, option.id) : removeItem(item.id))}
              aria-label={copy.removeNamed(food ? foodName(food, locale) : copy.foodFallback)}
              title={copy.remove}
              className="rounded-md p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </td>
      </tr>
    );
  };

  const pickerItem = picker?.kind === "alternative" ? meal.items.find((it) => it.id === picker.itemId) : undefined;
  const pickerItemFood = pickerItem ? getFood(pickerItem.foodId) : undefined;
  const mealKcal = rangeText(range.min.calories, range.max.calories, (n) => formatKcal(n, locale));

  return (
    <section className="rounded-xl border border-border bg-card shadow-sm" aria-label={meal.name || copy.meal}>
      <header className="flex items-center justify-between gap-4 rounded-t-xl border-b border-border bg-zinc-200 px-5 py-3">
        <input
          value={meal.name}
          onChange={(e) => onChange({ ...meal, name: e.target.value })}
          aria-label={copy.mealName}
          placeholder={copy.mealName}
          className="-ml-2 min-w-0 flex-1 rounded-md bg-transparent px-2 py-1 text-base font-semibold text-card-foreground placeholder:text-muted-foreground hover:bg-muted/60 focus:bg-muted/60 focus:outline-none focus:ring-2 focus:ring-ring"
        />
        <div className="flex shrink-0 items-center gap-4">
          <p className="text-sm tabular-nums text-muted-foreground">
            <span className="font-semibold text-card-foreground">{mealKcal}</span> {copy.kcal}
          </p>
          {onSaveToLibrary && (
            <button
              type="button"
              onClick={onSaveToLibrary}
              disabled={meal.items.length === 0}
              title={copy.saveToLibrary}
              className="inline-flex items-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent disabled:hover:text-muted-foreground"
            >
              <BookmarkPlus className="h-4 w-4" />
              {copy.saveToLibrary}
            </button>
          )}
          {onDelete && (
            <button
              type="button"
              onClick={onDelete}
              aria-label={copy.deleteNamedMeal(meal.name || copy.mealFallback)}
              title={copy.deleteMeal}
              className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          )}
        </div>
      </header>

      {/* When to eat it and a note for the client. */}
      <div className="flex flex-col gap-2 border-b border-border/60 px-5 py-2.5 sm:flex-row sm:items-center">
        <label className="flex items-center gap-2 sm:w-72">
          <Clock className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
          <span className="sr-only">{extra.when}</span>
          <input
            list={timingListId}
            value={meal.timing ?? ""}
            onChange={(e) => onChange({ ...meal, timing: e.target.value })}
            placeholder={extra.whenPlaceholder}
            className="h-8 w-full rounded-md border border-transparent bg-transparent px-2 text-sm text-card-foreground placeholder:text-muted-foreground hover:border-border focus:border-border focus:bg-card focus:outline-none focus:ring-2 focus:ring-ring"
          />
          <datalist id={timingListId}>
            {extra.timingPresets.map((p) => (
              <option key={p} value={p} />
            ))}
          </datalist>
        </label>
        <label className="flex min-w-0 flex-1 items-center gap-2">
          <StickyNote className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
          <span className="sr-only">{extra.mealNote}</span>
          <input
            value={meal.note ?? ""}
            onChange={(e) => onChange({ ...meal, note: e.target.value })}
            placeholder={extra.mealNotePlaceholder}
            className="h-8 w-full rounded-md border border-transparent bg-transparent px-2 text-sm text-card-foreground placeholder:text-muted-foreground hover:border-border focus:border-border focus:bg-card focus:outline-none focus:ring-2 focus:ring-ring"
          />
        </label>
      </div>

      {meal.items.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs font-medium text-muted-foreground">
                <th scope="col" className="px-5 py-2 font-medium">{copy.food}</th>
                <th scope="col" className="w-52 px-3 py-2 font-medium">{copy.amount}</th>
                <th scope="col" className="w-24 px-3 py-2 text-right font-medium">{copy.calories}</th>
                <th scope="col" className="w-24 px-3 py-2 text-right font-medium">{copy.protein}</th>
                <th scope="col" className="w-24 px-3 py-2 text-right font-medium">{copy.carbs}</th>
                <th scope="col" className="w-24 px-3 py-2 text-right font-medium">{copy.fat}</th>
                <th scope="col" className="w-16 px-3 py-2"><span className="sr-only">{copy.actions}</span></th>
              </tr>
            </thead>
            <tbody>
              {meal.items.flatMap((item) => [
                renderOption(item, item, false),
                ...(item.alternatives ?? []).map((alt) => renderOption(item, alt, true)),
              ])}
            </tbody>
            <tfoot>
              <tr className="border-t border-border bg-muted/40 font-semibold text-card-foreground">
                <th scope="row" className="px-5 py-2 text-left">{copy.mealTotal}</th>
                <td className="px-3 py-2 font-normal tabular-nums text-muted-foreground">
                  {rangeText(
                    meal.items.reduce((s, it) => s + it.grams, 0),
                    meal.items.reduce((s, it) => s + (it.gramsMax ?? it.grams), 0),
                    (n) => formatGrams(n, locale)
                  )}{" "}
                  g
                </td>
                <td className="px-3 py-2 text-right tabular-nums">{mealKcal}</td>
                <td className="px-3 py-2 text-right tabular-nums">{formatGrams(totals.protein, locale)} g</td>
                <td className="px-3 py-2 text-right tabular-nums">{formatGrams(totals.carbs, locale)} g</td>
                <td className="px-3 py-2 text-right tabular-nums">{formatGrams(totals.fat, locale)} g</td>
                <td />
              </tr>
            </tfoot>
          </table>
          {hasAlternatives && <p className="px-5 pt-2 text-xs text-muted-foreground">{extra.alternativesNote}</p>}
        </div>
      )}

      <div className="relative px-5 py-3">
        {meal.items.length === 0 && <p className="mb-2 text-sm text-muted-foreground">{copy.noFoodsYet}</p>}
        <button
          type="button"
          onClick={() => setPicker({ kind: "add" })}
          aria-expanded={picker?.kind === "add"}
          className="-ml-2 inline-flex items-center gap-1.5 rounded-md px-2 py-1.5 text-sm font-medium text-beshaped-dark-green transition-colors hover:bg-beshaped-green/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Plus className="h-4 w-4" />
          {copy.addFood}
        </button>
        {picker?.kind === "alternative" && pickerItemFood && (
          <p className="mt-1 text-xs font-medium text-muted-foreground">
            {extra.alternativeTo(foodName(pickerItemFood, locale))}
          </p>
        )}
        {picker && <FoodPicker onSelect={pickFood} onClose={() => setPicker(null)} />}
      </div>
    </section>
  );
}

/**
 * The amount of a food: one number, or a range typed as "150-200". Keeps what the coach is typing (e.g. "150-")
 * until it's a valid amount, so typing a range isn't fought by the field.
 */
function AmountInput({
  amount,
  amountMax,
  autoFocus,
  ariaLabel,
  hint,
  onChange,
}: {
  amount: number;
  amountMax: number | null;
  autoFocus: boolean;
  ariaLabel: string;
  hint: string;
  onChange: (amount: number, amountMax: number | undefined) => void;
}) {
  const shown = amount === 0 ? "" : amountMax != null ? `${amount}-${amountMax}` : String(amount);
  const [draft, setDraft] = useState<string | null>(null);

  return (
    <input
      type="text"
      inputMode="decimal"
      autoFocus={autoFocus}
      onFocus={(e) => autoFocus && e.currentTarget.select()}
      value={draft ?? shown}
      title={hint}
      onChange={(e) => {
        setDraft(e.target.value);
        const parsed = parseAmountText(e.target.value);
        if (parsed) onChange(parsed.amount, parsed.amountMax);
      }}
      onBlur={() => setDraft(null)}
      aria-label={ariaLabel}
      className="h-8 w-20 rounded-md border border-border bg-card px-2 text-sm tabular-nums text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
    />
  );
}
