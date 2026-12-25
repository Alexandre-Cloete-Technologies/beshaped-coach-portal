"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowRight, Camera, ClipboardList, Dumbbell, Loader2, Scale } from "lucide-react";
import { collection, getDocs, query, where } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { requireServerResult } from "@/lib/firebase/serverResult";
import { useMessages } from "@/lib/i18n/LocaleProvider";
import { cn } from "@/lib/utils";
import { fetchClientPlans } from "@/app/nutrition/lib/clientPlans";
import Panel, { Badge, EmptyState, Stat } from "./components/Panel";
import LineChart from "./components/LineChart";
import { parseLocalDate } from "@/app/assessment/lib/dates";
import ChangeCoachModal from "@/app/components/ChangeCoachModal";
import { useStaff } from "@/lib/staff";
import { LatestAssessment, type Assessments } from "./AssessmentPanels";
import StatusBadge from "./components/StatusBadge";
import {
  dayKey,
  isProgramDay,
  startOfDay,
  startOfWeek,
  toDate,
  weekStreak,
  type ClientWorkoutLog,
  type LoadState,
  type WeightEntry,
} from "./lib/clientLogs";
import { signedWeight, useClientFormats, type ClientFormats } from "./lib/formats";
import type { ClientProfile, ClientTab } from "./page";

type Logs = LoadState<ClientWorkoutLog[]> & { reload: () => void };
type Weights = LoadState<WeightEntry[]> & { reload: () => void };

const WEEKS = 8;

const byProgramDay = (a: ClientWorkoutLog, b: ClientWorkoutLog) =>
  a.phaseNumber - b.phaseNumber || a.weekNumber - b.weekNumber || a.dayNumber - b.dayNumber;

/** Program progress from the client's logs: the same rule as the dashboard (one log per program day). */
function programSummary(logs: ClientWorkoutLog[], programId: string | null) {
  const programLogs = programId ? logs.filter((l) => l.programId === programId) : [];
  const completed = programLogs.filter((l) => l.status === "completed").length;
  const open = programLogs.filter((l) => l.status === "to-be-completed" || l.status === "in-progress").sort(byProgramDay);
  const next = open.find((l) => l.status === "in-progress") ?? open[0] ?? null;
  return { total: programLogs.length, completed, next };
}

function LoadingRow({ label }: { label: string }) {
  return (
    <p className="flex items-center gap-2 py-6 text-sm text-muted-foreground" role="status">
      <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
      {label}
    </p>
  );
}

function PanelLink({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex items-center gap-1 text-sm font-medium text-beshaped-dark-green hover:underline dark:text-beshaped-green"
    >
      {children}
      <ArrowRight className="h-3.5 w-3.5" aria-hidden />
    </button>
  );
}

export default function Overview({
  client,
  workoutLogs,
  weights,
  assessments,
  onSelectTab,
  onCoachChange,
}: {
  client: ClientProfile;
  workoutLogs: Logs;
  weights: Weights;
  assessments: Assessments;
  onSelectTab: (tab: ClientTab) => void;
  onCoachChange: (coachId: string | null) => void;
}) {
  const copy = useMessages().clientDetail;
  const f = useClientFormats();

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <div className="min-w-0 space-y-6 lg:col-span-2">
        <TrainingPanel client={client} logs={workoutLogs} f={f} onSelectTab={onSelectTab} />
        <ConsistencyPanel logs={workoutLogs} f={f} />
        <RecentWorkoutsPanel logs={workoutLogs} f={f} onSelectTab={onSelectTab} />
      </div>
      <div className="space-y-6">
        <BodyweightPanel weights={weights} f={f} onSelectTab={onSelectTab} />
        <AssessmentPanel assessments={assessments} f={f} onSelectTab={onSelectTab} />
        <NutritionPanel clientId={client.id} f={f} onSelectTab={onSelectTab} />
        <Panel title={copy.details}>
          <dl className="space-y-3 text-sm">
            {[
              [copy.email, client.email ?? copy.notAdded],
              [copy.phone, client.phone ?? copy.notAdded],
              [copy.clientSinceLabel, client.memberSince ? f.dateWithYear(client.memberSince) : copy.unknown],
              [copy.goals, client.goals ?? copy.notAdded],
            ].map(([label, value]) => (
              <div key={label} className="grid grid-cols-[7rem_1fr] gap-3">
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="min-w-0 break-words text-foreground">{value}</dd>
              </div>
            ))}
            <CoachRow client={client} onChange={onCoachChange} />
          </dl>
        </Panel>
      </div>
    </div>
  );
}

/** Admins see and change the client's coach; a coach's clients are always their own, so they don't get this row. */
function CoachRow({ client, onChange }: { client: ClientProfile; onChange: (coachId: string | null) => void }) {
  const t = useMessages();
  const staff = useStaff();
  const [open, setOpen] = useState(false);
  if (!staff) return null;
  const coach = staff.find((s) => s.id === client.coachId);
  return (
    <div className="grid grid-cols-[7rem_1fr] gap-3">
      <dt className="text-muted-foreground">{t.coach}</dt>
      <dd className="flex min-w-0 items-baseline justify-between gap-3">
        <span className={cn("min-w-0 break-words", coach ? "text-foreground" : "font-medium text-amber-600 dark:text-amber-400")}>
          {coach ? (t.placeholders[coach.name] ?? coach.name) : t.changeCoach.noCoach}
        </span>
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="shrink-0 font-medium text-beshaped-dark-green hover:underline dark:text-beshaped-green"
        >
          {coach ? t.changeCoach.change : t.changeCoach.choose}
        </button>
        {open && <ChangeCoachModal client={client} staff={staff} onClose={() => setOpen(false)} onChanged={onChange} />}
      </dd>
    </div>
  );
}

function AssessmentPanel({
  assessments,
  f,
  onSelectTab,
}: {
  assessments: Assessments;
  f: ClientFormats;
  onSelectTab: (tab: ClientTab) => void;
}) {
  const t = useMessages();
  const records = assessments.status === "ready" ? assessments.data : [];
  return (
    <Panel
      title={t.assessment.lastAssessment}
      description={records.length > 0 ? f.relative(parseLocalDate(records[0].date)!) : undefined}
      action={records.length > 0 && <PanelLink onClick={() => onSelectTab("progress")}>{t.clientDetail.view}</PanelLink>}
    >
      {assessments.status === "loading" && <LoadingRow label={t.clientDetail.loading} />}
      {assessments.status === "error" && <LoadError onRetry={assessments.reload} />}
      {assessments.status === "ready" && records.length === 0 && (
        <EmptyState icon={<ClipboardList className="h-5 w-5" />} title={t.assessment.panelEmpty} hint={t.assessment.panelEmptyHint} />
      )}
      {records.length > 0 && <LatestAssessment records={records} f={f} />}
    </Panel>
  );
}

function TrainingPanel({
  client,
  logs,
  f,
  onSelectTab,
}: {
  client: ClientProfile;
  logs: Logs;
  f: ClientFormats;
  onSelectTab: (tab: ClientTab) => void;
}) {
  const copy = useMessages().clientDetail;
  const data = useMemo(() => (logs.status === "ready" ? logs.data : []), [logs]);
  const program = client.activeProgram;
  const summary = useMemo(() => programSummary(data, program?.id ?? null), [data, program?.id]);
  const streak = useMemo(() => weekStreak(data), [data]);
  const lastWorkout = useMemo(() => {
    let last: Date | null = null;
    for (const log of data) {
      const at = log.status === "completed" ? (log.completedAt ?? log.day) : null;
      if (at && (!last || at > last)) last = at;
    }
    return last;
  }, [data]);

  const percent = summary.total ? Math.round((summary.completed / summary.total) * 100) : 0;
  const finished = summary.total > 0 && !summary.next;

  return (
    <Panel
      title={copy.training}
      description={program?.name ?? copy.noProgram}
      action={
        program?.source === "free" || !program ? (
          <PanelLink onClick={() => onSelectTab("programs")}>{copy.assignProgram}</PanelLink>
        ) : finished ? (
          <Badge tone="success">{copy.programComplete}</Badge>
        ) : (
          <Badge>{copy.active}</Badge>
        )
      }
    >
      {logs.status === "loading" && <LoadingRow label={copy.loadingWorkouts} />}
      {logs.status === "error" && <LoadError onRetry={logs.reload} />}
      {logs.status === "ready" && (
        <>
          {program && summary.total > 0 && (
            <div className="mb-5">
              <div className="mb-1.5 flex items-baseline justify-between text-sm">
                <span className="text-muted-foreground">{copy.workoutsDone(summary.completed, summary.total)}</span>
                <span className="font-medium tabular-nums text-foreground">{percent}%</span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-muted">
                <div className="h-full rounded-full bg-beshaped-dark-green" style={{ width: `${percent}%` }} />
              </div>
            </div>
          )}
          <dl className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-4">
            <Stat label={copy.lastWorkout} value={lastWorkout ? f.relative(lastWorkout) : copy.never} />
            <Stat
              label={copy.upNext}
              value={summary.next ? summary.next.workoutName : finished ? copy.allDone : "—"}
              hint={
                summary.next
                  ? summary.next.status === "in-progress"
                    ? copy.inProgress
                    : copy.programDay(summary.next.phaseNumber, summary.next.weekNumber, summary.next.dayNumber)
                  : undefined
              }
            />
            <Stat label={copy.completed} value={f.integer(summary.completed)} />
            <Stat label={copy.weekStreak} value={copy.weeksValue(streak)} />
          </dl>
          {program?.source !== "current" && (
            <p className="mt-4 text-sm text-muted-foreground">
              {!program ? copy.noProgramHint : program.source === "free" ? copy.freeProgramHint : copy.listedProgramHint}
            </p>
          )}
        </>
      )}
    </Panel>
  );
}

function LoadError({ onRetry }: { onRetry: () => void }) {
  const copy = useMessages().clientDetail;
  return (
    <div role="alert" className="flex items-center justify-between gap-3 py-2 text-sm text-destructive">
      <span>{copy.loadFailed}</span>
      <button type="button" onClick={onRetry} className="font-medium text-foreground underline-offset-4 hover:underline">
        {copy.retry}
      </button>
    </div>
  );
}

function ConsistencyPanel({ logs, f }: { logs: Logs; f: ClientFormats }) {
  const copy = useMessages().clientDetail;
  const weeks = useMemo(() => {
    const thisWeek = startOfWeek(new Date());
    const buckets = Array.from({ length: WEEKS }, (_, i) => {
      const start = new Date(thisWeek);
      start.setDate(start.getDate() - (WEEKS - 1 - i) * 7);
      return { start, completed: 0, skipped: 0 };
    });
    if (logs.status === "ready") {
      for (const log of logs.data) {
        if (!log.day || (log.status !== "completed" && log.status !== "skipped")) continue;
        const idx = Math.round((startOfWeek(log.day).getTime() - buckets[0].start.getTime()) / (7 * 86_400_000));
        if (idx < 0 || idx >= WEEKS) continue;
        if (log.status === "completed") buckets[idx].completed += 1;
        else buckets[idx].skipped += 1;
      }
    }
    return buckets;
  }, [logs]);

  const lastFour = weeks.slice(-4).reduce((n, w) => n + w.completed, 0);
  const max = Math.max(1, ...weeks.map((w) => w.completed + w.skipped));
  // The app has no way to skip a workout today, so the skipped key only shows when there is something to explain.
  const anySkipped = weeks.some((w) => w.skipped > 0);

  return (
    <Panel
      title={copy.consistency}
      description={logs.status === "ready" ? copy.consistencySummary(lastFour, f.number(lastFour / 4)) : undefined}
    >
      {logs.status === "loading" && <LoadingRow label={copy.loadingWorkouts} />}
      {logs.status === "error" && <LoadError onRetry={logs.reload} />}
      {logs.status === "ready" && (
        <>
          <ol className="flex h-36 items-end gap-1.5 sm:gap-3" aria-label={copy.consistency}>
            {weeks.map((week, i) => {
              const isCurrent = i === weeks.length - 1;
              const label = copy.weekBar(f.date(week.start), week.completed, week.skipped);
              return (
                <li key={week.start.getTime()} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1.5" title={label} aria-label={label}>
                  <span className="text-xs tabular-nums text-muted-foreground">{week.completed || ""}</span>
                  <div className="flex w-full max-w-10 flex-1 flex-col justify-end">
                    {week.skipped > 0 && (
                      <div
                        className={cn("w-full bg-red-200 dark:bg-red-900/50", !week.completed && "rounded-b-md", "rounded-t-md")}
                        style={{ height: `${(week.skipped / max) * 100}%` }}
                      />
                    )}
                    {week.completed > 0 && (
                      <div
                        className={cn(
                          "w-full rounded-b-md",
                          !week.skipped && "rounded-t-md",
                          isCurrent ? "bg-beshaped-dark-green" : "bg-beshaped-dark-green/70"
                        )}
                        style={{ height: `${(week.completed / max) * 100}%` }}
                      />
                    )}
                    {/* An empty week still shows a baseline, so the row reads as a chart. */}
                    {!week.completed && !week.skipped && <div className="h-1 w-full rounded-full bg-muted" />}
                  </div>
                  <span className={cn("text-center text-[11px] leading-tight sm:whitespace-nowrap", isCurrent ? "font-medium text-foreground" : "text-muted-foreground")}>
                    {isCurrent ? copy.thisWeek : f.date(week.start)}
                  </span>
                </li>
              );
            })}
          </ol>
          <div className="mt-3 flex gap-4 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-sm bg-beshaped-dark-green" aria-hidden />
              {copy.completed}
            </span>
            {anySkipped && (
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-sm bg-red-200 dark:bg-red-900/50" aria-hidden />
                {copy.skipped}
              </span>
            )}
          </div>
        </>
      )}
    </Panel>
  );
}

function RecentWorkoutsPanel({
  logs,
  f,
  onSelectTab,
}: {
  logs: Logs;
  f: ClientFormats;
  onSelectTab: (tab: ClientTab) => void;
}) {
  const copy = useMessages().clientDetail;
  const pathname = usePathname();
  const recent = useMemo(
    () =>
      logs.status === "ready"
        ? logs.data
            .filter((l) => l.day)
            .sort((a, b) => (b.completedAt ?? b.day!).getTime() - (a.completedAt ?? a.day!).getTime())
            .slice(0, 5)
        : [],
    [logs]
  );

  return (
    <Panel
      title={copy.recentWorkouts}
      action={recent.length > 0 && <PanelLink onClick={() => onSelectTab("workout-history")}>{copy.viewAll}</PanelLink>}
      bodyClassName="px-0 pb-2 pt-2"
    >
      {logs.status === "loading" && <div className="px-5"><LoadingRow label={copy.loadingWorkouts} /></div>}
      {logs.status === "error" && <div className="px-5"><LoadError onRetry={logs.reload} /></div>}
      {logs.status === "ready" && recent.length === 0 && (
        <div className="px-5 pb-3">
          <EmptyState icon={<Dumbbell className="h-5 w-5" />} title={copy.noWorkoutsYet} hint={copy.noWorkoutsYetHint} />
        </div>
      )}
      {recent.length > 0 && (
        <ul className="divide-y divide-border">
          {recent.map((log) => {
            const sets = log.exercises.flatMap((e) => e.sets);
            const done = sets.filter((s) => s.completed).length;
            return (
              <li key={log.id}>
                <Link
                  href={`${pathname}?tab=workout-history&day=${dayKey(log.day!)}`}
                  scroll={false}
                  className="flex items-center gap-4 px-5 py-3 transition-colors hover:bg-muted/50"
                >
                  <div className="w-20 shrink-0 text-sm text-muted-foreground">{f.relative(log.day!)}</div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-foreground">{log.workoutName}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {isProgramDay(log)
                        ? [log.programName, copy.programDay(log.phaseNumber, log.weekNumber, log.dayNumber)].filter(Boolean).join(" · ")
                        : copy.routine}
                    </p>
                  </div>
                  <div className="hidden shrink-0 text-right text-xs tabular-nums text-muted-foreground sm:block">
                    {sets.length > 0 && <div>{copy.setsDone(done, sets.length)}</div>}
                    {log.durationSeconds && <div>{f.duration(log.durationSeconds)}</div>}
                  </div>
                  <StatusBadge status={log.status} />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}

function BodyweightPanel({
  weights,
  f,
  onSelectTab,
}: {
  weights: Weights;
  f: ClientFormats;
  onSelectTab: (tab: ClientTab) => void;
}) {
  const copy = useMessages().clientDetail;
  const entries = useMemo(() => (weights.status === "ready" ? weights.data : []), [weights]);
  const latest = entries[entries.length - 1];
  const today = useMemo(() => startOfDay(new Date()), []);
  // Change over the last 30 days: against the latest weigh-in on or before 30 days ago, else the first one.
  const baseline = useMemo(() => {
    if (entries.length < 2) return null;
    const cutoff = new Date(today);
    cutoff.setDate(cutoff.getDate() - 30);
    const before = entries.filter((e) => e.date <= cutoff);
    return before[before.length - 1] ?? entries[0];
  }, [entries, today]);
  const change = latest && baseline && baseline !== latest ? latest.weight - baseline.weight : null;
  const recent = entries.filter((e) => e.date.getTime() >= today.getTime() - 90 * 86_400_000);
  const series = (recent.length >= 2 ? recent : entries).map((e) => ({
    date: e.date,
    value: e.weight,
    label: `${f.weight(e.weight, e.unit)} · ${f.date(e.date)}`,
  }));

  return (
    <Panel
      title={copy.bodyweight}
      action={entries.length > 0 && <PanelLink onClick={() => onSelectTab("progress")}>{copy.view}</PanelLink>}
    >
      {weights.status === "loading" && <LoadingRow label={copy.loading} />}
      {weights.status === "error" && <LoadError onRetry={weights.reload} />}
      {weights.status === "ready" && !latest && (
        <EmptyState icon={<Scale className="h-5 w-5" />} title={copy.noWeighIns} hint={copy.noWeighInsHint} />
      )}
      {latest && (
        <>
          <div className="flex items-end justify-between gap-3">
            <div>
              <p className="text-2xl font-semibold tabular-nums text-foreground">{f.weight(latest.weight, latest.unit)}</p>
              <p className="mt-0.5 text-xs text-muted-foreground">{copy.lastWeighIn(f.relative(latest.date))}</p>
            </div>
            {change !== null && (
              <div className="text-right">
                <p className="text-sm font-medium tabular-nums text-foreground">
                  {signedWeight(f, change, latest.unit)}
                </p>
                <p className="text-xs text-muted-foreground">{copy.since(f.date(baseline!.date))}</p>
              </div>
            )}
          </div>
          {series.length >= 2 && (
            <LineChart className="mt-4" points={series} height={64} compact ariaLabel={copy.bodyweightTrend} />
          )}
        </>
      )}
    </Panel>
  );
}

/**
 * Meal photos (`nutritionLogs`) from the last 7 days. Foods ticked off in the client's plan (`nutritionDayLogs`) aren't
 * counted here; the Nutrition tab shows those.
 */
function NutritionPanel({
  clientId,
  f,
  onSelectTab,
}: {
  clientId: string;
  f: ClientFormats;
  onSelectTab: (tab: ClientTab) => void;
}) {
  const copy = useMessages().clientDetail;
  const [state, setState] = useState<LoadState<{ planName: string | null; perDay: number[] }>>({ status: "loading" });
  const [reloadKey, setReloadKey] = useState(0);
  const days = useMemo(() => {
    const today = startOfDay(new Date());
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(today);
      d.setDate(d.getDate() - (6 - i));
      return d;
    });
  }, []);

  useEffect(() => {
    let cancelled = false;
    const keys = days.map(dayKey);
    Promise.all([
      fetchClientPlans(clientId),
      // userId only (no composite index needed); the week is picked out here.
      getDocs(query(collection(db, "nutritionLogs"), where("userId", "==", clientId))),
    ])
      .then(([plans, snapshot]) => {
        const perDay = keys.map(() => 0);
        for (const d of requireServerResult(snapshot).docs) {
          const data = d.data();
          const eatenAt = toDate(data.eatenAt);
          const key = typeof data.date === "string" ? data.date : eatenAt ? dayKey(eatenAt) : null;
          const i = key ? keys.indexOf(key) : -1;
          if (i >= 0) perDay[i] += 1;
        }
        const planName = plans.find((p) => p.status === "active")?.name ?? null;
        if (!cancelled) setState({ status: "ready", data: { planName, perDay } });
      })
      .catch((error) => {
        console.error("Error loading the nutrition summary:", error);
        if (!cancelled) setState({ status: "error" });
      });
    return () => {
      cancelled = true;
    };
  }, [clientId, days, reloadKey]);

  const perDay = state.status === "ready" ? state.data.perDay : [];
  const total = perDay.reduce((a, b) => a + b, 0);
  const daysWithMeals = perDay.filter((n) => n > 0).length;
  const max = Math.max(3, ...perDay);

  return (
    <Panel
      title={copy.nutrition}
      description={state.status === "ready" && state.data.planName ? copy.planLabel(state.data.planName) : undefined}
      action={<PanelLink onClick={() => onSelectTab("nutrition")}>{copy.view}</PanelLink>}
    >
      {state.status === "loading" && <LoadingRow label={copy.loading} />}
      {state.status === "error" && <LoadError onRetry={() => setReloadKey((k) => k + 1)} />}
      {state.status === "ready" && total === 0 && (
        <EmptyState icon={<Camera className="h-5 w-5" />} title={copy.noMealPhotos} hint={copy.noMealPhotosHint} />
      )}
      {state.status === "ready" && total > 0 && (
        <>
          <dl className="grid grid-cols-2 gap-4">
            <Stat label={copy.mealPhotos} value={f.integer(total)} />
            <Stat label={copy.daysWithMeals} value={copy.daysLoggedValue(daysWithMeals, 7)} />
          </dl>
          <ol className="mt-4 grid grid-cols-7 gap-1.5">
            {days.map((d, i) => {
              const n = perDay[i];
              const label = copy.dayMeals(f.date(d), n);
              return (
                <li key={d.getTime()} className="flex flex-col items-center gap-1" title={label} aria-label={label}>
                  <div className="relative h-10 w-full overflow-hidden rounded bg-muted">
                    {n > 0 && (
                      <div
                        className="absolute inset-x-0 bottom-0 bg-beshaped-dark-green"
                        style={{ height: `${Math.min(100, (n / max) * 100)}%` }}
                      />
                    )}
                  </div>
                  <span className="text-[10px] uppercase text-muted-foreground">{f.weekday(d).slice(0, 2)}</span>
                </li>
              );
            })}
          </ol>
          <p className="mt-3 text-xs text-muted-foreground">{copy.mealPhotosHint}</p>
        </>
      )}
    </Panel>
  );
}
