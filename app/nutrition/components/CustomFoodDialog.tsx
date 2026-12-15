"use client";

import { useEffect, useId, useState } from "react";
import { useLocale, useMessages } from "@/lib/i18n/LocaleProvider";
import { cn } from "@/lib/utils";
import { type Food, formatKcal } from "../lib/foods";
import { useSignedInCoach } from "@/lib/auth/AuthProvider";
import { addFood, updateFood } from "../lib/foodItems";

const CATEGORIES: Food["category"][] = ["Grains", "Protein", "Dairy", "Vegetables", "Fruit", "Fats", "Other"];

type Basis = "100g" | "serving";

const inputClass =
  "h-10 w-full rounded-lg border border-border bg-card px-3 text-sm text-card-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring";

const num = (text: string) => {
  const n = Number(text.replace(",", "."));
  return text.trim() !== "" && Number.isFinite(n) && n >= 0 ? n : null;
};

const round = (n: number) => String(Math.round(n * 10) / 10);

/**
 * Add or edit a custom food. Values can be typed per 100 g or per serving, as printed on the packet; they're
 * stored per 100 g like the built-in foods. Calories can be left empty and are worked out from the macros.
 */
export default function CustomFoodDialog({
  food,
  initialName = "",
  onSaved,
  onClose,
}: {
  /** Editing this food; omit to add a new one. */
  food?: Food;
  /** For a new food, e.g. what the coach searched for. */
  initialName?: string;
  onSaved: (food: Food) => void;
  onClose: () => void;
}) {
  const { locale } = useLocale();
  const t = useMessages();
  const copy = t.nutritionExtra;
  const base = t.nutrition;
  const id = useId();

  const [name, setName] = useState(food?.name ?? initialName);
  const [category, setCategory] = useState<Food["category"]>(food?.category ?? "Other");
  const [basis, setBasis] = useState<Basis>("100g");
  const [serving, setServing] = useState(food?.gramsPerPiece ? String(food.gramsPerPiece) : "");
  const [values, setValues] = useState({
    calories: food ? round(food.per100g.calories) : "",
    protein: food ? round(food.per100g.protein) : "",
    carbs: food ? round(food.per100g.carbs) : "",
    fat: food ? round(food.per100g.fat) : "",
  });
  const [showErrors, setShowErrors] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const author = useSignedInCoach();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const servingGrams = num(serving);
  const protein = num(values.protein) ?? 0;
  const carbs = num(values.carbs) ?? 0;
  const fat = num(values.fat) ?? 0;
  const kcalFromMacros = protein * 4 + carbs * 4 + fat * 9;
  const typedKcal = num(values.calories);
  const mismatch =
    typedKcal != null && kcalFromMacros > 0 && Math.abs(typedKcal - kcalFromMacros) / Math.max(typedKcal, kcalFromMacros) > 0.15;

  const nameMissing = name.trim() === "";
  const servingMissing = basis === "serving" && !(servingGrams && servingGrams > 0);

  /** Switching basis converts the typed numbers, so the food itself doesn't change. */
  const switchBasis = (next: Basis) => {
    if (next === basis) return;
    if (servingGrams && servingGrams > 0) {
      const factor = next === "serving" ? servingGrams / 100 : 100 / servingGrams;
      setValues((v) => {
        const conv = (text: string) => (num(text) != null ? round((num(text) as number) * factor) : text);
        return { calories: conv(v.calories), protein: conv(v.protein), carbs: conv(v.carbs), fat: conv(v.fat) };
      });
    }
    setBasis(next);
  };

  const save = async () => {
    if (saving) return;
    if (nameMissing || servingMissing) {
      setShowErrors(true);
      return;
    }
    const toPer100 = basis === "serving" && servingGrams ? 100 / servingGrams : 1;
    const calories = typedKcal ?? kcalFromMacros;
    const input = {
      name,
      category,
      per100g: {
        calories: calories * toPer100,
        protein: protein * toPer100,
        carbs: carbs * toPer100,
        fat: fat * toPer100,
      },
      gramsPerPiece: servingGrams && servingGrams > 0 ? servingGrams : undefined,
    };
    setSaving(true);
    setSaveError(false);
    try {
      if (food) {
        await updateFood(food.id, input);
        onSaved({ ...food, ...input, name: input.name.trim() });
      } else {
        onSaved(await addFood(input, author));
      }
    } catch (error) {
      console.error("Error saving food:", error);
      setSaveError(true);
      setSaving(false);
    }
  };

  const fieldLabel = "mb-1.5 block text-xs font-medium text-muted-foreground";

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-title`}
        onClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
        className="w-full max-w-lg rounded-xl border border-border bg-card shadow-2xl"
      >
        <div className="border-b border-border px-6 py-4">
          <h2 id={`${id}-title`} className="text-lg font-semibold text-card-foreground">
            {food ? copy.editFood : copy.newFood}
          </h2>
        </div>

        <form
          className="space-y-4 px-6 py-5"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_10rem]">
            <div>
              <label htmlFor={`${id}-name`} className={fieldLabel}>
                {base.name}
              </label>
              <input
                id={`${id}-name`}
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Weet-Bix"
                aria-invalid={showErrors && nameMissing}
                className={cn(inputClass, showErrors && nameMissing && "border-destructive")}
              />
              {showErrors && nameMissing && <p className="mt-1 text-xs text-destructive">{copy.nameRequired}</p>}
            </div>
            <div>
              <label htmlFor={`${id}-category`} className={fieldLabel}>
                {copy.category}
              </label>
              <select
                id={`${id}-category`}
                value={category}
                onChange={(e) => setCategory(e.target.value as Food["category"])}
                className={inputClass}
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {t.foodCategory[c]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-end gap-4">
            <div>
              <p className={fieldLabel}>{copy.valuesPer}</p>
              <div role="radiogroup" aria-label={copy.valuesPer} className="flex h-10 gap-1 rounded-lg border border-border bg-muted/50 p-1">
                {(["100g", "serving"] as const).map((b) => (
                  <button
                    key={b}
                    type="button"
                    role="radio"
                    aria-checked={basis === b}
                    onClick={() => switchBasis(b)}
                    className={cn(
                      "rounded-md px-3 text-sm transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      basis === b ? "bg-card font-medium text-card-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    {b === "100g" ? copy.per100g : copy.perServing}
                  </button>
                ))}
              </div>
            </div>
            <div className="w-36">
              <label htmlFor={`${id}-serving`} className={fieldLabel}>
                {copy.servingSize}
              </label>
              <div className="relative">
                <input
                  id={`${id}-serving`}
                  inputMode="decimal"
                  value={serving}
                  onChange={(e) => setServing(e.target.value)}
                  aria-invalid={showErrors && servingMissing}
                  className={cn(inputClass, "pr-8 tabular-nums", showErrors && servingMissing && "border-destructive")}
                />
                <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs text-muted-foreground">g</span>
              </div>
            </div>
          </div>
          <p className={cn("-mt-2 text-xs", showErrors && servingMissing ? "text-destructive" : "text-muted-foreground")}>
            {basis === "serving" ? (showErrors && servingMissing ? copy.servingRequired : copy.servingSizeNeeded) : copy.servingSizeHint}
          </p>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {(
              [
                ["calories", base.calories, base.kcal],
                ["protein", base.protein, "g"],
                ["carbs", base.carbs, "g"],
                ["fat", base.fat, "g"],
              ] as const
            ).map(([key, label, unit]) => (
              <div key={key}>
                <label htmlFor={`${id}-${key}`} className={fieldLabel}>
                  {label}
                </label>
                <div className="relative">
                  <input
                    id={`${id}-${key}`}
                    inputMode="decimal"
                    value={values[key]}
                    onChange={(e) => setValues((v) => ({ ...v, [key]: e.target.value }))}
                    placeholder={key === "calories" && kcalFromMacros > 0 ? formatKcal(kcalFromMacros, locale) : "0"}
                    className={cn(inputClass, "pr-10 tabular-nums")}
                  />
                  <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs text-muted-foreground">
                    {unit}
                  </span>
                </div>
              </div>
            ))}
          </div>
          {kcalFromMacros > 0 && (
            <p className={cn("-mt-2 text-xs", mismatch ? "text-amber-700" : "text-muted-foreground")}>
              {mismatch
                ? copy.caloriesMismatch(formatKcal(kcalFromMacros, locale))
                : copy.caloriesFromMacros(formatKcal(kcalFromMacros, locale))}
            </p>
          )}

          {saveError && (
            <p role="alert" className="text-sm text-destructive">
              {t.nutritionData.foodSaveFailed}
            </p>
          )}
          <div className="flex justify-end gap-3 border-t border-border pt-4">
            <button
              type="button"
              onClick={onClose}
              className="h-10 rounded-lg border border-border bg-card px-4 text-sm font-medium text-card-foreground shadow-sm transition-colors hover:bg-muted"
            >
              {copy.cancel}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="h-10 rounded-lg bg-action px-4 text-sm font-medium text-white shadow-sm transition-colors hover:bg-action-hover disabled:opacity-60"
            >
              {copy.saveFood}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
