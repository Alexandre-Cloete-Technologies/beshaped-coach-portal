"use client";

import Link from "next/link";
import { ArrowRight, ClipboardList } from "lucide-react";
import { useMessages } from "@/lib/i18n/LocaleProvider";
import { parseLocalDate } from "@/app/assessment/lib/dates";
import {
  bmiRow,
  compositionRows,
  latestValue,
  measurementGroups,
  type LatestValue,
  type Row,
} from "@/app/assessment/lib/rows";
import type { AssessmentRecord } from "@/app/assessment/lib/store";
import Panel, { EmptyState, Stat } from "./components/Panel";
import type { LoadState } from "./lib/clientLogs";
import type { ClientFormats } from "./lib/formats";

export type Assessments = LoadState<AssessmentRecord[]> & { reload: () => void };

const day = (f: ClientFormats, date: string) => f.date(parseLocalDate(date)!);

function amount(f: ClientFormats, n: number, unit?: string) {
  return unit === "%" ? `${f.number(n)}%` : unit ? `${f.number(n)} ${unit}` : f.number(n);
}

/** The change since the measurement before, with its sign; both are rounded as shown, so the numbers add up. */
function change(f: ClientFormats, latest: LatestValue, unit?: string) {
  if (!latest.previous) return null;
  const round = (n: number) => Math.round(n * 10) / 10;
  const diff = round(round(latest.value) - round(latest.previous.value));
  return `${diff > 0 ? "+" : diff < 0 ? "−" : ""}${amount(f, Math.abs(diff), unit)}`;
}

/** Weight, body fat, lean mass and BMI from the client's newest assessment, for the Overview. */
export function LatestAssessment({ records, f }: { records: AssessmentRecord[]; f: ClientFormats }) {
  const copy = useMessages().assessment;
  const [weight, bodyFat, leanMass] = compositionRows(copy);
  const newest = records[0];
  const rows = [weight, bodyFat, leanMass, bmiRow(copy)].filter((row) => row.value(newest) !== undefined);
  if (rows.length === 0) return <p className="text-sm text-muted-foreground">{copy.panelNoResults}</p>;
  return (
    <dl className="grid grid-cols-2 gap-4">
      {rows.map((row) => (
        <Stat key={row.label} label={row.label} value={amount(f, row.value(newest)!, row.unit)} />
      ))}
    </dl>
  );
}

/** Every measurement from the client's assessments: the newest value of each and how it moved. Progress tab. */
export function AssessmentSection({
  clientId,
  archived,
  assessments,
  f,
  loading,
  failed,
}: {
  clientId: string;
  /** Archived clients aren't on the Assessment page, so there's nothing to link to. */
  archived: boolean;
  assessments: Assessments;
  f: ClientFormats;
  loading: React.ReactNode;
  failed: React.ReactNode;
}) {
  const t = useMessages();
  const copy = t.assessment;
  const records = assessments.status === "ready" ? assessments.data : [];
  const newest = records[0];
  const composition = [...compositionRows(copy), bmiRow(copy)].flatMap((row) => {
    const latest = latestValue(records, row);
    return latest ? [{ row, latest }] : [];
  });
  const about = newest && [
    day(f, newest.date),
    newest.age !== undefined && `${newest.age} ${copy.yearsUnit}`,
    newest.heightCm !== undefined && amount(f, newest.heightCm, "cm"),
  ];

  return (
    <Panel
      title={copy.panelTitle}
      description={about && about.filter(Boolean).join(" · ")}
      action={
        !archived &&
        assessments.status === "ready" && (
          <Link
            href={`/assessment?client=${encodeURIComponent(clientId)}${records.length ? "&tab=history" : ""}`}
            className="inline-flex items-center gap-1 text-sm font-medium text-beshaped-dark-green hover:underline dark:text-beshaped-green"
          >
            {records.length ? copy.panelHistory : copy.tabNew}
            <ArrowRight className="h-3.5 w-3.5" aria-hidden />
          </Link>
        )
      }
    >
      {assessments.status === "loading" && loading}
      {assessments.status === "error" && failed}
      {assessments.status === "ready" && !newest && (
        <EmptyState icon={<ClipboardList className="h-5 w-5" />} title={copy.panelEmpty} hint={copy.panelEmptyHint} />
      )}
      {composition.length > 0 && (
        <dl className="grid grid-cols-2 gap-x-4 gap-y-5 sm:grid-cols-3 xl:grid-cols-5">
          {composition.map(({ row, latest }) => (
            <Stat
              key={row.label}
              label={row.label}
              value={amount(f, latest.value, row.unit)}
              hint={
                latest.previous
                  ? `${change(f, latest, row.unit)} ${t.clientDetail.since(day(f, latest.previous.date))}`
                  : latest.date !== newest.date && day(f, latest.date)
              }
            />
          ))}
        </dl>
      )}
      {newest && (
        <div className="mt-6 grid gap-x-10 gap-y-6 md:grid-cols-2">
          {measurementGroups(copy, records).map((group) => (
            <MeasurementTable key={group.title} title={group.title} rows={group.rows} records={records} f={f} />
          ))}
        </div>
      )}
    </Panel>
  );
}

function MeasurementTable({
  title,
  rows,
  records,
  f,
}: {
  title: string;
  rows: Row[];
  records: AssessmentRecord[];
  f: ClientFormats;
}) {
  const copy = useMessages().assessment;
  const newestDate = records[0].date;
  return (
    <table className="w-full self-start text-sm">
      <thead>
        <tr className="border-b border-border text-xs text-muted-foreground">
          <th scope="col" className="py-2 text-left font-medium">{title}</th>
          <th scope="col" className="py-2 text-right font-medium">{copy.latest}</th>
          <th scope="col" className="w-24 py-2 text-right font-medium">{copy.change}</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-border">
        {rows.map((row) => {
          const latest = latestValue(records, row)!;
          return (
            <tr key={row.label}>
              <th scope="row" className="py-2 pr-3 text-left font-normal text-foreground">
                {row.label}
                {/* Not measured last time: say how old the value is. */}
                {latest.date !== newestDate && (
                  <span className="ml-1.5 text-xs text-muted-foreground">{day(f, latest.date)}</span>
                )}
              </th>
              <td className="whitespace-nowrap py-2 text-right tabular-nums text-foreground">{amount(f, latest.value, row.unit)}</td>
              <td
                className="whitespace-nowrap py-2 text-right tabular-nums text-muted-foreground"
                title={latest.previous ? copy.sinceDay(day(f, latest.previous.date)) : undefined}
              >
                {change(f, latest, row.unit) ?? "—"}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
