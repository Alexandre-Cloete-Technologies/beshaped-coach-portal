"use client";

import { useEffect, useMemo, useState } from "react";
import Image from "next/image";
import { Camera, Dumbbell, Loader2, Scale, X } from "lucide-react";
import { useMessages } from "@/lib/i18n/LocaleProvider";
import { cn } from "@/lib/utils";
import Panel, { EmptyState, Stat } from "./components/Panel";
import LineChart from "./components/LineChart";
import { AssessmentSection, type Assessments } from "./AssessmentPanels";
import {
  isSameDay,
  sessionMetrics,
  useProgressPhotos,
  type ClientWorkoutLog,
  type LoadState,
  type LoggedSet,
  type SessionMetrics,
  type StrengthMetric,
  type WeightEntry,
} from "./lib/clientLogs";
import { signedWeight, useClientFormats } from "./lib/formats";

type Logs = LoadState<ClientWorkoutLog[]> & { reload: () => void };
type Weights = LoadState<WeightEntry[]> & { reload: () => void };
type Range = "30" | "90" | "all";

function Loading({ label }: { label: string }) {
  return (
    <p className="flex items-center gap-2 py-8 text-sm text-muted-foreground" role="status">
      <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
      {label}
    </p>
  );
}

function Retry({ onRetry }: { onRetry: () => void }) {
  const copy = useMessages().clientDetail;
  return (
    <div role="alert" className="flex items-center justify-between py-4 text-sm text-destructive">
      <span>{copy.loadFailed}</span>
      <button type="button" onClick={onRetry} className="font-medium text-foreground hover:underline">
        {copy.retry}
      </button>
    </div>
  );
}

/** Measured progress only: bodyweight, assessments, each exercise per session (the app's measures) and progress photos. */
export default function Progress({
  clientId,
  archived,
  workoutLogs,
  weights,
  assessments,
}: {
  clientId: string;
  archived: boolean;
  workoutLogs: Logs;
  weights: Weights;
  assessments: Assessments;
}) {
  const copy = useMessages().clientDetail;
  const f = useClientFormats();
  return (
    <div className="space-y-6">
      <BodyweightSection weights={weights} />
      <AssessmentSection
        clientId={clientId}
        archived={archived}
        assessments={assessments}
        f={f}
        loading={<Loading label={copy.loading} />}
        failed={<Retry onRetry={assessments.reload} />}
      />
      <StrengthSection logs={workoutLogs} />
      <PhotosSection clientId={clientId} weights={weights} />
    </div>
  );
}

function RangePicker({ value, onChange }: { value: Range; onChange: (r: Range) => void }) {
  const copy = useMessages().clientDetail;
  const options: [Range, string][] = [
    ["30", copy.range30],
    ["90", copy.range90],
    ["all", copy.rangeAll],
  ];
  return (
    <div className="flex max-w-full flex-wrap rounded-lg border border-border bg-muted/50 p-0.5" role="radiogroup" aria-label={copy.range}>
      {options.map(([r, label]) => (
        <button
          key={r}
          type="button"
          role="radio"
          aria-checked={value === r}
          onClick={() => onChange(r)}
          className={cn(
            "rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
            value === r ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
          )}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

function BodyweightSection({ weights }: { weights: Weights }) {
  const copy = useMessages().clientDetail;
  const f = useClientFormats();
  const [range, setRange] = useState<Range>("90");
  const all = useMemo(() => (weights.status === "ready" ? weights.data : []), [weights]);
  const today = useMemo(() => new Date(), []);
  const shown = useMemo(() => {
    if (range === "all") return all;
    const since = today.getTime() - Number(range) * 86_400_000;
    return all.filter((e) => e.date.getTime() >= since);
  }, [all, range, today]);
  const latest = all[all.length - 1];
  const first = shown[0];
  const change = latest && first && first !== latest ? latest.weight - first.weight : null;
  const unit = latest?.unit ?? "kg";
  const signed = (n: number) => signedWeight(f, n, unit);

  return (
    <Panel
      title={copy.bodyweight}
      description={latest ? copy.weighInCount(all.length) : undefined}
      wideAction
      action={all.length > 1 && <RangePicker value={range} onChange={setRange} />}
    >
      {weights.status === "loading" && <Loading label={copy.loading} />}
      {weights.status === "error" && <Retry onRetry={weights.reload} />}
      {weights.status === "ready" && !latest && (
        <EmptyState icon={<Scale className="h-5 w-5" />} title={copy.noWeighIns} hint={copy.noWeighInsHint} />
      )}
      {latest && (
        <div className="grid gap-6 xl:grid-cols-[1fr_16rem]">
          <div className="min-w-0">
            <dl className="mb-5 grid grid-cols-3 gap-4">
              <Stat label={copy.current} value={f.weight(latest.weight, unit)} hint={f.relative(latest.date)} />
              <Stat
                label={copy.change}
                value={change !== null ? signed(change) : "—"}
                hint={first && change !== null ? copy.since(f.date(first.date)) : undefined}
              />
              <Stat
                label={copy.range}
                value={
                  shown.length
                    ? `${f.number(Math.min(...shown.map((e) => e.weight)))}–${f.weight(Math.max(...shown.map((e) => e.weight)), unit)}`
                    : "—"
                }
              />
            </dl>
            {shown.length >= 2 ? (
              <LineChart
                points={shown.map((e) => ({ date: e.date, value: e.weight, label: `${f.weight(e.weight, e.unit)} · ${f.date(e.date)}` }))}
                formatTick={(v) => f.number(v)}
                formatDate={f.date}
                ariaLabel={copy.bodyweightTrend}
              />
            ) : (
              <p className="rounded-lg border border-dashed border-border py-10 text-center text-sm text-muted-foreground">
                {copy.notEnoughWeighIns}
              </p>
            )}
          </div>
          <div className="min-w-0">
            <h3 className="mb-2 text-xs font-medium text-muted-foreground">{copy.weighIns}</h3>
            <ul className="max-h-72 divide-y divide-border overflow-y-auto rounded-lg border border-border text-sm">
              {[...all].reverse().map((e, i, list) => {
                const previous = list[i + 1];
                const delta = previous ? e.weight - previous.weight : null;
                return (
                  <li key={e.id} className="flex items-center justify-between gap-3 px-3 py-2">
                    <span className="text-muted-foreground">{f.date(e.date)}</span>
                    <span className="flex items-baseline gap-2 tabular-nums">
                      {delta !== null && delta !== 0 && (
                        <span className="text-xs text-muted-foreground">{delta > 0 ? "+" : "−"}{f.number(Math.abs(delta))}</span>
                      )}
                      <span className="font-medium text-foreground">{f.weight(e.weight, e.unit)}</span>
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      )}
    </Panel>
  );
}

function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: [T, string][];
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div className="flex max-w-full flex-wrap rounded-lg border border-border bg-muted/50 p-0.5" role="radiogroup" aria-label={label}>
      {options.map(([v, text]) => (
        <button
          key={v}
          type="button"
          role="radio"
          aria-checked={value === v}
          onClick={() => onChange(v)}
          className={cn(
            "whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
            value === v ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
          )}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

type SessionPoint = { date: Date; metrics: SessionMetrics };

function StrengthSection({ logs }: { logs: Logs }) {
  const copy = useMessages().clientDetail;
  const f = useClientFormats();
  // The app's exercise screen opens on best set volume; the coach starts from the same chart.
  const [metric, setMetric] = useState<StrengthMetric>("bestSetVolume");

  // Per exercise, each completed session's numbers, oldest first. Exercises never done with a weight are left out:
  // every measure is weight-based, so their chart would be flat at zero.
  const byExercise = useMemo(() => {
    const map = new Map<string, SessionPoint[]>();
    if (logs.status !== "ready") return map;
    for (const log of logs.data) {
      if (log.status !== "completed" || !log.day) continue;
      for (const exercise of log.exercises) {
        const metrics = sessionMetrics(exercise);
        if (!metrics) continue;
        const list = map.get(exercise.name) ?? [];
        list.push({ date: log.completedAt ?? log.day, metrics });
        map.set(exercise.name, list);
      }
    }
    for (const [name, list] of map) {
      if (!list.some((p) => p.metrics.heaviestWeight > 0)) map.delete(name);
      else list.sort((a, b) => a.date.getTime() - b.date.getTime());
    }
    return map;
  }, [logs]);

  // Most-trained exercises first.
  const names = useMemo(
    () => [...byExercise.keys()].sort((a, b) => byExercise.get(b)!.length - byExercise.get(a)!.length || a.localeCompare(b)),
    [byExercise]
  );
  const [picked, setPicked] = useState<string | null>(null);
  const exercise = picked && byExercise.has(picked) ? picked : names[0];
  const series = exercise ? byExercise.get(exercise)! : [];
  const value = (p: SessionPoint) => p.metrics[metric];
  const best = series.reduce<SessionPoint | null>((b, p) => (!b || value(p) > value(b) ? p : b), null);
  const first = series[0];
  const last = series[series.length - 1];

  const setText = (set: LoggedSet) => copy.setWeightReps(f.number(set.weight ?? 0), set.reps ?? 0);
  // The set behind a session's number; total volume is the whole session, so it has none.
  const setFor = (p: SessionPoint) =>
    metric === "heaviestWeight" ? setText(p.metrics.heaviestSet) : metric === "bestSetVolume" ? setText(p.metrics.bestVolumeSet) : null;
  const kg = (n: number) => f.weight(metric === "heaviestWeight" ? n : Math.round(n));

  const metricOptions: [StrengthMetric, string][] = [
    ["heaviestWeight", copy.metricHeaviest],
    ["bestSetVolume", copy.metricBestSet],
    ["totalVolume", copy.metricTotal],
  ];

  return (
    <Panel
      title={copy.strength}
      description={copy.strengthHint}
      wideAction
      action={
        names.length > 0 && (
          <div className="flex min-w-0 flex-wrap items-center gap-2 sm:justify-end">
            <Segmented value={metric} options={metricOptions} onChange={setMetric} label={copy.metric} />
            <select
              value={exercise}
              onChange={(e) => setPicked(e.target.value)}
              aria-label={copy.exercise}
              className="h-8 max-w-56 rounded-lg border border-border bg-card px-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            >
              {names.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </div>
        )
      }
    >
      {logs.status === "loading" && <Loading label={copy.loadingWorkouts} />}
      {logs.status === "error" && <Retry onRetry={logs.reload} />}
      {logs.status === "ready" && names.length === 0 && (
        <EmptyState icon={<Dumbbell className="h-5 w-5" />} title={copy.noLiftsYet} hint={copy.noLiftsYetHint} />
      )}
      {exercise && best && first && last && (
        <>
          <dl className="mb-5 grid grid-cols-3 gap-4">
            <Stat label={copy.best} value={kg(value(best))} hint={[setFor(best), f.date(best.date)].filter(Boolean).join(" · ")} />
            <Stat label={copy.lastSession} value={kg(value(last))} hint={[setFor(last), f.relative(last.date)].filter(Boolean).join(" · ")} />
            <Stat
              label={copy.change}
              value={series.length > 1 ? signedWeight(f, Math.round((value(last) - value(first)) * 10) / 10) : "—"}
              hint={copy.sessionsCount(series.length)}
            />
          </dl>
          {series.length >= 2 ? (
            <LineChart
              points={series.map((p) => ({
                date: p.date,
                value: value(p),
                label: [kg(value(p)), setFor(p), f.date(p.date)].filter(Boolean).join(" · "),
              }))}
              formatTick={(v) => f.number(v)}
              formatDate={f.date}
              ariaLabel={copy.strengthTrend(exercise)}
            />
          ) : (
            <p className="rounded-lg border border-dashed border-border py-10 text-center text-sm text-muted-foreground">
              {copy.notEnoughSessions}
            </p>
          )}
        </>
      )}
    </Panel>
  );
}

function PhotosSection({ clientId, weights }: { clientId: string; weights: Weights }) {
  const copy = useMessages().clientDetail;
  const f = useClientFormats();
  const photosState = useProgressPhotos(clientId);
  // Newest first; with the weigh-in from the same day, when there is one.
  const photos = useMemo(() => {
    if (photosState.status !== "ready") return [];
    const entries = weights.status === "ready" ? weights.data : [];
    return photosState.data.map((p) => ({ ...p, weighIn: entries.find((e) => isSameDay(e.date, p.date)) ?? null }));
  }, [photosState, weights]);
  const [open, setOpen] = useState<number | null>(null);

  useEffect(() => {
    if (open === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(null);
      if (e.key === "ArrowRight") setOpen((i) => (i === null ? i : Math.min(photos.length - 1, i + 1)));
      if (e.key === "ArrowLeft") setOpen((i) => (i === null ? i : Math.max(0, i - 1)));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, photos.length]);

  const current = open !== null ? photos[open] : null;
  const caption = (p: (typeof photos)[number], date: string) =>
    p.weighIn ? `${date} · ${f.weight(p.weighIn.weight, p.weighIn.unit)}` : date;

  return (
    <Panel title={copy.progressPhotos} description={photos.length ? copy.photoCount(photos.length) : undefined}>
      {photosState.status === "loading" && <Loading label={copy.loading} />}
      {photosState.status === "error" && <Retry onRetry={photosState.reload} />}
      {photosState.status === "ready" && photos.length === 0 && (
        <EmptyState icon={<Camera className="h-5 w-5" />} title={copy.noPhotos} hint={copy.noPhotosHint} />
      )}
      {photos.length > 0 && (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {photos.map((p, i) => (
            <li key={p.id}>
              <button
                type="button"
                onClick={() => setOpen(i)}
                className="group block w-full overflow-hidden rounded-lg border border-border bg-muted text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <div className="relative aspect-[3/4]">
                  <Image src={p.url} alt={copy.photoFrom(f.date(p.date))} fill unoptimized className="object-cover transition-transform group-hover:scale-[1.02]" />
                </div>
                <div className="flex items-center justify-between px-2.5 py-1.5 text-xs">
                  <span className="text-foreground">{f.date(p.date)}</span>
                  {p.weighIn && <span className="tabular-nums text-muted-foreground">{f.weight(p.weighIn.weight, p.weighIn.unit)}</span>}
                </div>
              </button>
            </li>
          ))}
        </ul>
      )}

      {current && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-6"
          role="dialog"
          aria-modal="true"
          aria-label={copy.photoFrom(f.date(current.date))}
          onClick={() => setOpen(null)}
        >
          <button
            type="button"
            onClick={() => setOpen(null)}
            aria-label={copy.close}
            className="absolute right-4 top-4 rounded-full bg-white/10 p-2 text-white hover:bg-white/20"
          >
            <X className="h-5 w-5" />
          </button>
          <figure className="flex max-h-full flex-col items-center" onClick={(e) => e.stopPropagation()}>
            <div className="relative h-[80vh] w-[60vh] max-w-[90vw]">
              <Image src={current.url} alt="" fill unoptimized className="rounded-lg object-contain" />
            </div>
            <figcaption className="mt-3 text-sm text-white/80">{caption(current, f.dateLong(current.date))}</figcaption>
          </figure>
        </div>
      )}
    </Panel>
  );
}
