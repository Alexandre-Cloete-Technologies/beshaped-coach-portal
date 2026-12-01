"use client";

import { CalendarDays, CheckCircle2, Circle, CircleDashed, CloudCheck } from "lucide-react";
import { cn } from "@/lib/utils";
import { BMI_BANDS } from "../lib/bodyComposition";
import { formatDate, relativeDay } from "../lib/dates";
import { useLocale, useMessages } from "@/lib/i18n/LocaleProvider";

export interface SectionProgress {
  id: string;
  label: string;
  filled: number;
  total: number;
}

/**
 * The results of the form so far, kept in view while the coach types: BMI and its band, body fat %, and what's
 * still missing per section (each row jumps to its section).
 */
export default function AssessmentSummary({
  clientName,
  assessedOn,
  bmi,
  bodyFat,
  skinfoldTotal,
  bodyFatHint,
  sections,
}: {
  clientName: string | null;
  /** The day the assessment was done. */
  assessedOn: Date | null;
  bmi: { value: number; band: number } | null;
  bodyFat: number | null;
  skinfoldTotal: { sum: number; count: number };
  /** Why body fat can't be worked out yet, when it can't. */
  bodyFatHint: string | null;
  sections: SectionProgress[];
}) {
  const { locale } = useLocale();
  const copy = useMessages().assessment;
  return (
    <aside
      aria-label={copy.summaryLabel}
      className="overflow-hidden rounded-xl border border-border bg-card shadow-sm"
    >
      <div className="border-b border-border px-5 py-4">
        <h2 className="text-lg font-semibold text-card-foreground">{copy.summary}</h2>
        <p className="mt-0.5 flex items-center gap-1.5 text-sm text-muted-foreground">
          <CalendarDays className="size-3.5 shrink-0" />
          <span className="truncate">
            {clientName ? `${clientName} · ` : ""}
            {assessedOn ? (
              <>
                {formatDate(assessedOn, locale)}
                <span className="text-muted-foreground/70">
                  {" "}
                  ({relativeDay(assessedOn, { today: copy.todayWord, yesterday: copy.yesterdayWord, daysAgo: copy.daysAgo })})
                </span>
              </>
            ) : (
              copy.noDate
            )}
          </span>
        </p>
      </div>

      <div className="grid gap-px bg-border sm:grid-cols-2 xl:grid-cols-1">
        {/* BMI */}
        <div className="bg-card px-5 py-4">
          <p className="text-xs font-medium text-muted-foreground">{copy.bmi}</p>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-2xl font-semibold tabular-nums text-card-foreground">
              {bmi ? bmi.value.toFixed(1) : "—"}
            </span>
            {bmi && <span className="text-sm text-muted-foreground">{copy.bmiBands[bmi.band] ?? BMI_BANDS[bmi.band].label}</span>}
          </div>
          <BmiScale band={bmi?.band ?? null} bandLabels={copy.bmiBands} />
          {!bmi && <p className="mt-2 text-xs text-muted-foreground">{copy.addHeightWeight}</p>}
        </div>

        {/* Body fat */}
        <div className="bg-card px-5 py-4">
          <p className="text-xs font-medium text-muted-foreground">{copy.bodyFat}</p>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-2xl font-semibold tabular-nums text-card-foreground">
              {bodyFat !== null ? `${bodyFat.toFixed(1)}%` : "—"}
            </span>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            {bodyFatHint ?? copy.skinfoldTotal(skinfoldTotal.sum.toFixed(1))}
          </p>
        </div>
      </div>

      {/* Progress per section */}
      <div className="border-t border-border px-2 py-2">
        <ul>
          {sections.map((s) => {
            const done = s.filled === s.total;
            const Icon = done ? CheckCircle2 : s.filled > 0 ? CircleDashed : Circle;
            return (
              <li key={s.id}>
                <a
                  href={`#${s.id}`}
                  className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-card-foreground transition-colors hover:bg-muted"
                >
                  <Icon
                    className={cn(
                      "size-4 shrink-0",
                      done ? "text-beshaped-dark-green dark:text-beshaped-green" : "text-muted-foreground"
                    )}
                  />
                  <span className="flex-1">{s.label}</span>
                  <span className="text-xs tabular-nums text-muted-foreground">
                    {s.filled}/{s.total}
                  </span>
                </a>
              </li>
            );
          })}
        </ul>
      </div>

      <div className="flex items-center gap-2 border-t border-border bg-muted/40 px-5 py-3 text-xs text-muted-foreground">
        <CloudCheck className="size-4 shrink-0" />
        {copy.draftNote}
      </div>
    </aside>
  );
}

/** The six BMI bands as one segmented bar, with the client's band filled in. */
function BmiScale({ band, bandLabels }: { band: number | null; bandLabels: string[] }) {
  return (
    <div className="mt-3">
      <div className="flex gap-1" aria-hidden="true">
        {BMI_BANDS.map((b, i) => (
          <span
            key={b.label}
            title={`${bandLabels[i] ?? b.label}: ${b.max === Infinity ? `${b.min}+` : `${b.min}–${b.max}`}`}
            className={cn("h-1.5 flex-1 rounded-full", i === band ? "bg-primary" : "bg-muted")}
          />
        ))}
      </div>
      {/* Band boundaries, each under the gap between two segments. */}
      <div className="relative mt-1.5 h-3.5 text-[11px] tabular-nums text-muted-foreground" aria-hidden="true">
        {BMI_BANDS.slice(1).map((b, i) => (
          <span
            key={b.label}
            className="absolute -translate-x-1/2 leading-none"
            style={{ left: `${((i + 1) / BMI_BANDS.length) * 100}%` }}
          >
            {b.min}
          </span>
        ))}
      </div>
    </div>
  );
}
