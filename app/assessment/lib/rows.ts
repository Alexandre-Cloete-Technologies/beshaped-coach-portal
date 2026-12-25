import type { Messages } from "@/lib/i18n/messages";
import { LIMB_ROWS, SKINFOLD_SITES, TORSO_FIELDS } from "./fields";
import { massSplit, type AssessmentRecord } from "./store";

/** One measurement: its name in the portal's language and how to read it from a saved assessment. */
export type Row = { label: string; unit?: string; value: (r: AssessmentRecord) => number | undefined };

/** Weight and body composition, the measurements that get a chart. */
export function compositionRows(copy: Messages["assessment"]): Row[] {
  return [
    { label: copy.weight, unit: "kg", value: (r) => r.weightKg },
    { label: copy.bodyFat, unit: "%", value: (r) => r.results?.bodyFatPercent },
    { label: copy.leanMass, unit: "kg", value: (r) => massSplit(r)?.leanKg },
    { label: copy.fatMass, unit: "kg", value: (r) => massSplit(r)?.fatKg },
  ];
}

export function bmiRow(copy: Messages["assessment"]): Row {
  return { label: copy.bmi, value: (r) => r.results?.bmi };
}

/** Circumferences and skinfolds, in the order of the form; only what these records have at least once. */
export function measurementGroups(copy: Messages["assessment"], records: AssessmentRecord[]): { title: string; rows: Row[] }[] {
  const groups: { title: string; rows: Row[] }[] = [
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
  ];
  return onlyMeasured(groups, records);
}

/** Leaves out rows no record has, and groups with no rows left. */
export function onlyMeasured<G extends { rows: Row[] }>(groups: G[], records: AssessmentRecord[]): G[] {
  return groups
    .map((g) => ({ ...g, rows: g.rows.filter((row) => records.some((r) => row.value(r) !== undefined)) }))
    .filter((g) => g.rows.length > 0);
}

export interface LatestValue {
  value: number;
  /** YYYY-MM-DD it was measured. */
  date: string;
  /** The measurement before it, when there is one. */
  previous: { value: number; date: string } | null;
}

/** A row's newest value and the one before it. Records come newest first; ones without this measurement are skipped. */
export function latestValue(records: AssessmentRecord[], row: Row): LatestValue | null {
  const measured = records.flatMap((r) => {
    const value = row.value(r);
    return value === undefined ? [] : [{ value, date: r.date }];
  });
  return measured.length ? { ...measured[0], previous: measured[1] ?? null } : null;
}
