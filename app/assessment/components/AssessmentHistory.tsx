"use client";

import { useEffect, useRef } from "react";
import { Pencil, Trash2 } from "lucide-react";
import LineChart from "@/app/clients/[id]/components/LineChart";
import { useLocale, useMessages } from "@/lib/i18n/LocaleProvider";
import { formatDate, parseLocalDate } from "../lib/dates";
import { LIMB_ROWS, PHOTO_POSES, SKINFOLD_SITES, TORSO_FIELDS } from "../lib/fields";
import { massSplit, type AssessmentRecord } from "../lib/store";
import StoredPhoto from "./StoredPhoto";

type Row = { label: string; unit?: string; value: (r: AssessmentRecord) => number | undefined };

/** A client's saved assessments: how weight and body composition moved, then every value side by side by date. */
export default function AssessmentHistory({
  records,
  onEdit,
  onDelete,
}: {
  /** Newest first, as `listAssessments` gives them. */
  records: AssessmentRecord[];
  onEdit: (record: AssessmentRecord) => void;
  onDelete: (record: AssessmentRecord) => void;
}) {
  const { locale } = useLocale();
  const copy = useMessages().assessment;
  // Read left to right, oldest to newest, like the spreadsheet this replaces.
  const byDate = [...records].reverse();
  const day = (r: AssessmentRecord) => formatDate(parseLocalDate(r.date)!, locale);

  // Short, so the labels under a chart fit side by side on a phone.
  const axisDay = (d: Date) =>
    d.toLocaleDateString(locale === "af" ? "af-ZA" : undefined, { day: "numeric", month: "short", year: "2-digit" });

  // Start at the newest column.
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (scroller.current) scroller.current.scrollLeft = scroller.current.scrollWidth;
  }, [records]);

  const composition: Row[] = [
    { label: copy.weight, unit: "kg", value: (r) => r.weightKg },
    { label: copy.bodyFat, unit: "%", value: (r) => r.results?.bodyFatPercent },
    { label: copy.leanMass, unit: "kg", value: (r) => massSplit(r)?.leanKg },
    { label: copy.fatMass, unit: "kg", value: (r) => massSplit(r)?.fatKg },
  ];
  const groups: { title: string; rows: Row[] }[] = [
    {
      title: copy.bodyComposition,
      rows: [...composition, { label: copy.bmi, value: (r: AssessmentRecord) => r.results?.bmi }],
    },
    {
      title: copy.circumferences,
      rows: [
        ...TORSO_FIELDS.map(({ key, label }) => ({
          label: copy.torsoFields[key] ?? label,
          unit: "cm",
          value: (r: AssessmentRecord) => r.circumferencesCm?.[key],
        })),
        ...LIMB_ROWS.flatMap((row) =>
          ([["left", copy.left], ["right", copy.right]] as const).map(([side, word]) => ({
            label: copy.sided(copy.limbRows[row.id] ?? row.label, word),
            unit: "cm",
            value: (r: AssessmentRecord) => r.circumferencesCm?.[row[side]],
          }))
        ),
      ],
    },
    {
      title: copy.skinfolds,
      rows: SKINFOLD_SITES.map((site) => ({
        label: copy.skinfoldSites[site] ?? site,
        unit: "mm",
        value: (r: AssessmentRecord) => r.skinfoldsMm?.[site.toLowerCase()],
      })),
    },
  ]
    // Only what was measured at least once.
    .map((g) => ({ ...g, rows: g.rows.filter((row) => records.some((r) => row.value(r) !== undefined)) }))
    .filter((g) => g.rows.length > 0);

  const labelCell = "sticky left-0 z-10 w-44 min-w-44 border-r border-border bg-card px-5 text-left font-normal";
  const iconButton =
    "flex size-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring";

  return (
    <div className="space-y-6">
      <div className="grid gap-6 md:grid-cols-2">
        {composition.map((row) => {
          const points = byDate.flatMap((r) => {
            const value = row.value(r);
            const suffix = row.unit === "%" ? "%" : ` ${row.unit}`;
            return value === undefined
              ? []
              : [{ date: parseLocalDate(r.date)!, value, label: `${value.toFixed(1)}${suffix} · ${day(r)}` }];
          });
          return (
            <section key={row.label} className="min-w-0 rounded-xl border border-border bg-card p-5 shadow-sm">
              <div className="mb-4 flex items-baseline justify-between gap-3">
                <h2 className="text-sm font-semibold text-card-foreground">{row.label}</h2>
                {points.length > 0 && (
                  <span className="text-xs tabular-nums text-muted-foreground">{points[points.length - 1].label}</span>
                )}
              </div>
              {points.length > 0 ? (
                <LineChart points={points} height={160} formatDate={axisDay} ariaLabel={copy.chartLabel(row.label)} />
              ) : (
                <p className="flex h-40 items-center justify-center px-6 text-center text-sm text-muted-foreground">
                  {row === composition[0] ? copy.noWeightYet : copy.noBodyFatYet}
                </p>
              )}
            </section>
          );
        })}
      </div>

      <section aria-label={copy.compare} className="overflow-hidden rounded-xl border border-border bg-card shadow-sm">
        <div ref={scroller} className="relative overflow-x-auto">
          <table className="w-max min-w-full text-sm">
            <thead>
              <tr className="border-b border-border">
                <th scope="col" className={`${labelCell} py-3 text-xs font-medium text-muted-foreground`}>
                  {copy.measurement}
                </th>
                {byDate.map((r) => (
                  <th key={r.id} scope="col" className="min-w-36 px-4 py-3 text-right align-top font-semibold text-card-foreground">
                    <span className="whitespace-nowrap">{day(r)}</span>
                    <div className="mt-1 flex justify-end gap-1 -mr-2">
                      <button type="button" onClick={() => onEdit(r)} aria-label={copy.editDay(day(r))} title={copy.edit} className={iconButton}>
                        <Pencil className="size-4" />
                      </button>
                      <button type="button" onClick={() => onDelete(r)} aria-label={copy.deleteDay(day(r))} title={copy.delete} className={iconButton}>
                        <Trash2 className="size-4" />
                      </button>
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            {groups.map((g) => (
              <tbody key={g.title} className="border-b border-border last:border-0">
                <tr>
                  <th scope="rowgroup" className={`${labelCell} pb-1 pt-4 text-xs !font-medium text-muted-foreground`}>
                    {g.title}
                  </th>
                  <td colSpan={byDate.length} />
                </tr>
                {g.rows.map((row) => (
                  <tr key={row.label}>
                    <th scope="row" className={`${labelCell} py-2 text-card-foreground`}>
                      {row.label}
                      {row.unit && <span className="ml-1.5 text-xs text-muted-foreground">{row.unit}</span>}
                    </th>
                    {byDate.map((r) => {
                      const value = row.value(r);
                      return (
                        <td key={r.id} className="px-4 py-2 text-right tabular-nums text-card-foreground">
                          {value === undefined ? <span className="text-muted-foreground/60">—</span> : value.toFixed(1)}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            ))}
            <tbody>
              {PHOTO_POSES.filter(({ key }) => records.some((r) => r.photos?.[key])).map(({ key, label }) => (
                <tr key={key}>
                  <th scope="row" className={`${labelCell} py-3 align-top text-card-foreground`}>
                    {copy.photoAlt(copy.poses[key] ?? label)}
                  </th>
                  {byDate.map((r) => {
                    const path = r.photos?.[key];
                    return (
                      <td key={r.id} className="px-4 py-3 text-right align-top">
                        {path ? (
                          <div className="ml-auto aspect-[3/4] w-28 overflow-hidden rounded-lg border border-border">
                            <StoredPhoto link path={path} alt={`${copy.photoAlt(copy.poses[key] ?? label)}, ${day(r)}`} />
                          </div>
                        ) : (
                          <span className="text-muted-foreground/60">—</span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
              {records.some((r) => r.observations) && (
                <tr>
                  <th scope="row" className={`${labelCell} py-3 align-top text-card-foreground`}>
                    {copy.observations}
                  </th>
                  {byDate.map((r) => (
                    <td key={r.id} className="max-w-64 whitespace-pre-wrap break-words px-4 py-3 text-left align-top text-card-foreground">
                      {r.observations ?? <span className="block text-right text-muted-foreground/60">—</span>}
                    </td>
                  ))}
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
