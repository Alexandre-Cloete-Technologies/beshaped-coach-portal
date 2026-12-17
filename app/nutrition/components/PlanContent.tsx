"use client";

import { useId, type ReactNode } from "react";
import { Plus, X } from "lucide-react";
import { useMessages } from "@/lib/i18n/LocaleProvider";
import { cn } from "@/lib/utils";
import { GOAL_TYPES, type ClientMessage, type GoalType, type Guideline, type Supplement, newId } from "../lib/foods";

const inputClass =
  "h-9 w-full rounded-md border border-border bg-card px-3 text-sm text-card-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring";
const textareaClass =
  "w-full resize-y rounded-md border border-border bg-card px-3 py-2 text-sm text-card-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring";
const labelClass = "mb-1.5 block text-xs font-medium text-muted-foreground";
const ghostButton =
  "inline-flex items-center gap-1.5 rounded-md px-2 py-1.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50";

/** A plan section card: title and one line of help, then the fields; optional actions in the header. */
function PlanCard({ title, hint, actions, children }: { title: string; hint: string; actions?: ReactNode; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="rounded-xl border border-border bg-card shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border px-5 py-3.5">
        <div className="min-w-0">
          <h2 id={id} className="text-base font-semibold text-card-foreground">
            {title}
          </h2>
          <p className="mt-0.5 text-sm text-muted-foreground">{hint}</p>
        </div>
        {actions && <div className="-ml-2 flex flex-wrap items-center gap-1 sm:ml-0">{actions}</div>}
      </div>
      <div className="px-5 py-4">{children}</div>
    </section>
  );
}

/** The goal and a personal message at the top of the client's plan. */
export function ClientMessageCard({
  value,
  onChange,
}: {
  value: ClientMessage | undefined;
  onChange: (value: ClientMessage) => void;
}) {
  const copy = useMessages().nutritionExtra;
  const id = useId();
  const v = value ?? {};
  return (
    <PlanCard title={copy.clientMessageTitle} hint={copy.clientMessageHint}>
      <div className="grid gap-4 sm:grid-cols-[12rem_minmax(0,1fr)]">
        <div>
          <label htmlFor={`${id}-type`} className={labelClass}>
            {copy.goal}
          </label>
          <select
            id={`${id}-type`}
            value={v.goalType ?? ""}
            onChange={(e) => onChange({ ...v, goalType: (e.target.value || undefined) as GoalType | undefined })}
            className={inputClass}
          >
            <option value="">{copy.chooseGoal}</option>
            {GOAL_TYPES.map((g) => (
              <option key={g} value={g}>
                {copy.goalTypes[g]}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor={`${id}-goal`} className={labelClass}>
            {copy.goalDetail}
          </label>
          <input
            id={`${id}-goal`}
            value={v.goal ?? ""}
            onChange={(e) => onChange({ ...v, goal: e.target.value })}
            placeholder={copy.goalDetailPlaceholder}
            className={inputClass}
          />
        </div>
      </div>
      <div className="mt-4">
        <label htmlFor={`${id}-message`} className={labelClass}>
          {copy.message}
        </label>
        <textarea
          id={`${id}-message`}
          rows={3}
          value={v.message ?? ""}
          onChange={(e) => onChange({ ...v, message: e.target.value })}
          placeholder={copy.messagePlaceholder}
          className={textareaClass}
        />
      </div>
    </PlanCard>
  );
}

/** Titled sections of general advice (water, coffee, treats…), with the coach's defaults one click away. */
export function GuidelinesCard({
  guidelines,
  onChange,
  onLoadDefaults,
  onSaveDefaults,
}: {
  guidelines: Guideline[];
  onChange: (next: Guideline[]) => void;
  onLoadDefaults: () => void;
  onSaveDefaults: () => void;
}) {
  const copy = useMessages().nutritionExtra;
  const usedTitles = new Set(guidelines.map((g) => g.title.trim().toLowerCase()));
  const presets = copy.guidelinePresets.filter((p) => !usedTitles.has(p.toLowerCase()));

  const add = (title: string) => onChange([...guidelines, { id: newId(), title, text: "" }]);
  const update = (id: string, patch: Partial<Guideline>) =>
    onChange(guidelines.map((g) => (g.id === id ? { ...g, ...patch } : g)));

  return (
    <PlanCard
      title={copy.guidelinesTitle}
      hint={copy.guidelinesHint}
      actions={
        <>
          <button type="button" onClick={onLoadDefaults} className={ghostButton} title={copy.defaultsHint}>
            {copy.loadDefaults}
          </button>
          <button
            type="button"
            onClick={onSaveDefaults}
            disabled={guidelines.every((g) => !g.text.trim())}
            className={ghostButton}
            title={copy.defaultsHint}
          >
            {copy.saveDefaults}
          </button>
        </>
      }
    >
      {guidelines.length > 0 && (
        <ul className="mb-4 space-y-5 sm:space-y-3">
          {guidelines.map((g) => (
            <li key={g.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 sm:grid-cols-[10rem_minmax(0,1fr)_auto] sm:items-start">
              <input
                value={g.title}
                onChange={(e) => update(g.id, { title: e.target.value })}
                aria-label={copy.sectionTitle}
                placeholder={copy.sectionTitle}
                className={cn(inputClass, "font-medium")}
              />
              <textarea
                rows={2}
                value={g.text}
                onChange={(e) => update(g.id, { text: e.target.value })}
                aria-label={g.title || copy.sectionTitle}
                placeholder={copy.sectionTextPlaceholder}
                className={cn(textareaClass, "order-last col-span-2 sm:order-none sm:col-span-1")}
              />
              <button
                type="button"
                onClick={() => onChange(guidelines.filter((x) => x.id !== g.id))}
                aria-label={copy.removeSection(g.title || copy.sectionTitle)}
                className="flex size-9 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-medium text-muted-foreground">{copy.addSection}:</span>
        {[...presets, copy.otherSection].map((title) => (
          <button
            key={title}
            type="button"
            onClick={() => add(title === copy.otherSection ? "" : title)}
            className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-2.5 py-1 text-xs font-medium text-foreground transition-colors hover:border-foreground/20 hover:bg-muted"
          >
            <Plus className="h-3.5 w-3.5" />
            {title}
          </button>
        ))}
      </div>
    </PlanCard>
  );
}

/** What to take, when and how much; optionally "available from your coach". */
export function SupplementsCard({
  supplements,
  fromCoach,
  onChange,
  onFromCoachChange,
}: {
  supplements: Supplement[];
  fromCoach: boolean;
  onChange: (next: Supplement[]) => void;
  onFromCoachChange: (value: boolean) => void;
}) {
  const copy = useMessages().nutritionExtra;
  const listId = useId();
  const timingListId = useId();
  const update = (id: string, patch: Partial<Supplement>) =>
    onChange(supplements.map((s) => (s.id === id ? { ...s, ...patch } : s)));

  return (
    <PlanCard title={copy.supplementsTitle} hint={copy.supplementsHint}>
      <datalist id={listId}>
        {copy.supplementPresets.map((p) => (
          <option key={p} value={p} />
        ))}
      </datalist>
      <datalist id={timingListId}>
        {copy.timingPresets.map((p) => (
          <option key={p} value={p} />
        ))}
      </datalist>

      {supplements.length === 0 ? (
        <p className="mb-3 text-sm text-muted-foreground">{copy.noSupplements}</p>
      ) : (
        <div className="mb-4 space-y-5 sm:space-y-2">
          <div className="hidden grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_8rem_minmax(0,1.2fr)_2.25rem] gap-2 sm:grid">
            <span className={labelClass}>{copy.supplement}</span>
            <span className={labelClass}>{copy.when}</span>
            <span className={labelClass}>{copy.dose}</span>
            <span className={labelClass}>{copy.supplementNote}</span>
            <span />
          </div>
          {supplements.map((s) => (
            <div
              key={s.id}
              className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_2.25rem] gap-2 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_8rem_minmax(0,1.2fr)_2.25rem] sm:items-center"
            >
              <input
                list={listId}
                value={s.name}
                onChange={(e) => update(s.id, { name: e.target.value })}
                aria-label={copy.supplement}
                placeholder={copy.supplement}
                className={cn(inputClass, "order-1 col-span-2 font-medium sm:order-none sm:col-span-1")}
              />
              <input
                list={timingListId}
                value={s.timing ?? ""}
                onChange={(e) => update(s.id, { timing: e.target.value })}
                aria-label={copy.when}
                placeholder={copy.when}
                className={cn(inputClass, "order-3 sm:order-none")}
              />
              <input
                value={s.dose ?? ""}
                onChange={(e) => update(s.id, { dose: e.target.value })}
                aria-label={copy.dose}
                placeholder={copy.dosePlaceholder}
                className={cn(inputClass, "order-4 col-span-2 sm:order-none sm:col-span-1")}
              />
              <input
                value={s.note ?? ""}
                onChange={(e) => update(s.id, { note: e.target.value })}
                aria-label={copy.supplementNote}
                placeholder={copy.supplementNote}
                className={cn(inputClass, "order-5 col-span-3 sm:order-none sm:col-span-1")}
              />
              <button
                type="button"
                onClick={() => onChange(supplements.filter((x) => x.id !== s.id))}
                aria-label={copy.removeSupplement(s.name || copy.supplement)}
                className="order-2 flex size-9 sm:order-none items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => onChange([...supplements, { id: newId(), name: "" }])}
          className="-ml-2 inline-flex items-center gap-1.5 rounded-md px-2 py-1.5 text-sm font-medium text-beshaped-dark-green transition-colors hover:bg-beshaped-green/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Plus className="h-4 w-4" />
          {copy.addSupplement}
        </button>
        <label className="flex cursor-pointer items-center gap-2 text-sm text-card-foreground">
          <input
            type="checkbox"
            checked={fromCoach}
            onChange={(e) => onFromCoachChange(e.target.checked)}
            className="size-4 accent-action"
          />
          {copy.fromCoach}
        </label>
      </div>
    </PlanCard>
  );
}
