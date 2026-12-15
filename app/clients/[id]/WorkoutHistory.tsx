"use client";

import { useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ChevronDown, ChevronLeft, ChevronRight, Dumbbell, Loader2, Search, X } from "lucide-react";
import { useMessages } from "@/lib/i18n/LocaleProvider";
import { cn } from "@/lib/utils";
import { EmptyState } from "./components/Panel";
import StatusBadge from "./components/StatusBadge";
import {
  dayKey,
  isProgramDay,
  isSameDay,
  parseDayKey,
  startOfDay,
  startOfWeek,
  type ClientWorkoutLog,
  type LoadState,
  type LoggedSet,
} from "./lib/clientLogs";
import { useClientFormats, type ClientFormats } from "./lib/formats";

type Logs = LoadState<ClientWorkoutLog[]> & { reload: () => void };
type Period = "day" | "week" | "month";

const STATUS_DOT: Record<string, string> = {
  completed: "bg-beshaped-dark-green",
  "in-progress": "bg-amber-500",
  skipped: "bg-red-400",
};

/** The client's sessions (done, started and skipped) on a calendar and as a list, with every set they logged. */
export default function WorkoutHistory({ workoutLogs }: { workoutLogs: Logs }) {
  const copy = useMessages().clientDetail;
  const f = useClientFormats();
  const today = useMemo(() => startOfDay(new Date()), []);

  // ?day=YYYY-MM-DD (from the Overview's recent workouts) opens that day.
  const searchParams = useSearchParams();
  const dayParam = searchParams.get("day");
  const [syncedDayParam, setSyncedDayParam] = useState<string | null>(null);
  const [selected, setSelected] = useState<Date>(today);
  const [month, setMonth] = useState<Date>(new Date(today.getFullYear(), today.getMonth(), 1));
  const [period, setPeriod] = useState<Period>("month");
  const [search, setSearch] = useState("");
  if (dayParam !== syncedDayParam) {
    setSyncedDayParam(dayParam);
    const day = parseDayKey(dayParam);
    if (day) {
      setSelected(day);
      setMonth(new Date(day.getFullYear(), day.getMonth(), 1));
      setPeriod("day");
      setSearch("");
    }
  }

  // Sessions that happened (or were skipped) on a day, newest first. Scheduled days have no date and stay out.
  const sessions = useMemo(
    () =>
      workoutLogs.status === "ready"
        ? workoutLogs.data
            .filter((l) => l.day && l.status !== "to-be-completed")
            .sort((a, b) => (b.completedAt ?? b.day!).getTime() - (a.completedAt ?? a.day!).getTime())
        : [],
    [workoutLogs]
  );

  const byDay = useMemo(() => {
    const map = new Map<string, ClientWorkoutLog[]>();
    for (const s of sessions) {
      const key = dayKey(s.day!);
      map.set(key, [...(map.get(key) ?? []), s]);
    }
    return map;
  }, [sessions]);

  const query = search.trim().toLowerCase();
  const { title, list } = useMemo(() => {
    if (query) {
      return {
        title: copy.searchResults(search.trim()),
        list: sessions.filter(
          (s) =>
            s.workoutName.toLowerCase().includes(query) ||
            s.programName.toLowerCase().includes(query) ||
            s.exercises.some((e) => e.name.toLowerCase().includes(query))
        ),
      };
    }
    if (period === "day") {
      return { title: f.dateLong(selected), list: sessions.filter((s) => isSameDay(s.day, selected)) };
    }
    if (period === "week") {
      const from = startOfWeek(selected);
      const to = new Date(from);
      to.setDate(to.getDate() + 6);
      return {
        title: f.range(from, to),
        list: sessions.filter((s) => s.day! >= from && s.day! <= to),
      };
    }
    return {
      title: f.monthYear(month),
      list: sessions.filter((s) => s.day!.getFullYear() === month.getFullYear() && s.day!.getMonth() === month.getMonth()),
    };
  }, [query, search, period, selected, month, sessions, f, copy]);

  const monthCounts = useMemo(() => {
    const inMonth = sessions.filter(
      (s) => s.day!.getFullYear() === month.getFullYear() && s.day!.getMonth() === month.getMonth()
    );
    return {
      completed: inMonth.filter((s) => s.status === "completed").length,
      skipped: inMonth.filter((s) => s.status === "skipped").length,
    };
  }, [sessions, month]);
  // The app can't mark a workout skipped today, so the skipped key only shows when the client has one.
  const anySkipped = useMemo(() => sessions.some((s) => s.status === "skipped"), [sessions]);

  const shiftMonth = (by: number) => setMonth((m) => new Date(m.getFullYear(), m.getMonth() + by, 1));
  const pickDay = (day: Date) => {
    setSelected(day);
    if (day.getMonth() !== month.getMonth() || day.getFullYear() !== month.getFullYear()) {
      setMonth(new Date(day.getFullYear(), day.getMonth(), 1));
    }
    setPeriod("day");
    setSearch("");
  };
  const goToday = () => {
    setSelected(today);
    setMonth(new Date(today.getFullYear(), today.getMonth(), 1));
  };

  // Six Monday-first weeks around the shown month.
  const cells = useMemo(() => {
    const first = startOfWeek(month);
    return Array.from({ length: 42 }, (_, i) => {
      const d = new Date(first);
      d.setDate(first.getDate() + i);
      return d;
    });
  }, [month]);
  const weekdayHeads = cells.slice(0, 7).map((d) => f.weekday(d).slice(0, 2));

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[19rem_1fr]">
      {/* Calendar */}
      <section className="rounded-xl border border-border bg-card p-4 shadow-sm lg:sticky lg:top-6" aria-label={copy.calendar}>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-semibold capitalize text-foreground">{f.monthYear(month)}</h2>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={goToday}
              className="mr-1 rounded-md px-2 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              {copy.today}
            </button>
            <button
              type="button"
              onClick={() => shiftMonth(-1)}
              aria-label={copy.previousMonth}
              className="rounded-md p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => shiftMonth(1)}
              aria-label={copy.nextMonth}
              className="rounded-md p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-7 text-center" role="grid">
          {weekdayHeads.map((d, i) => (
            <div key={i} className="pb-1 text-[11px] font-medium uppercase text-muted-foreground" role="columnheader">
              {d}
            </div>
          ))}
          {cells.map((d) => {
            const inMonth = d.getMonth() === month.getMonth();
            const isSelected = !query && period === "day" && isSameDay(d, selected);
            const inSelectedWeek = !query && period === "week" && startOfWeek(d).getTime() === startOfWeek(selected).getTime();
            const isToday = isSameDay(d, today);
            const daySessions = byDay.get(dayKey(d)) ?? [];
            const label = daySessions.length
              ? `${f.dateLong(d)}: ${daySessions.map((s) => s.workoutName).join(", ")}`
              : f.dateLong(d);
            return (
              <button
                key={d.getTime()}
                type="button"
                role="gridcell"
                aria-selected={isSelected}
                aria-label={label}
                title={label}
                onClick={() => pickDay(d)}
                className={cn(
                  "relative flex h-10 flex-col items-center justify-center rounded-md text-sm tabular-nums transition-colors",
                  inSelectedWeek && "bg-muted",
                  isSelected
                    ? "bg-beshaped-dark-green font-semibold text-white"
                    : "hover:bg-muted",
                  !isSelected && (inMonth ? "text-foreground" : "text-muted-foreground/50"),
                  !isSelected && isToday && "font-semibold text-beshaped-dark-green dark:text-beshaped-green"
                )}
              >
                {d.getDate()}
                <span className="mt-0.5 flex h-1.5 gap-0.5" aria-hidden>
                  {daySessions.slice(0, 3).map((s) => (
                    <span
                      key={s.id}
                      className={cn("h-1.5 w-1.5 rounded-full", isSelected ? "bg-white" : STATUS_DOT[s.status])}
                    />
                  ))}
                </span>
              </button>
            );
          })}
        </div>

        <div className="mt-4 border-t border-border pt-3">
          <p className="text-xs text-muted-foreground">{copy.monthSummary(monthCounts.completed, monthCounts.skipped)}</p>
          <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
            {(["completed", "in-progress", ...(anySkipped ? (["skipped"] as const) : [])] as const).map((s) => (
              <span key={s} className="inline-flex items-center gap-1.5">
                <span className={cn("h-1.5 w-1.5 rounded-full", STATUS_DOT[s])} aria-hidden />
                {s === "completed" ? copy.completed : s === "in-progress" ? copy.inProgress : copy.skipped}
              </span>
            ))}
          </div>
        </div>
      </section>

      {/* List */}
      <section className="min-w-0" aria-live="polite">
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="text-lg font-semibold capitalize text-foreground">{title}</h2>
          <div className="flex items-center gap-2">
            <div className="flex shrink-0 rounded-lg border border-border bg-muted/50 p-0.5" role="radiogroup" aria-label={copy.period}>
              {(["day", "week", "month"] as const).map((p) => (
                <button
                  key={p}
                  type="button"
                  role="radio"
                  aria-checked={!query && period === p}
                  onClick={() => {
                    setPeriod(p);
                    setSearch("");
                    if (p === "month") setMonth(new Date(selected.getFullYear(), selected.getMonth(), 1));
                  }}
                  className={cn(
                    "rounded-md px-3 py-1 text-xs font-medium transition-colors",
                    !query && period === p ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  {p === "day" ? copy.day : p === "week" ? copy.week : copy.month}
                </button>
              ))}
            </div>
            <div className="relative min-w-0 flex-1 sm:flex-none">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={copy.searchWorkouts}
                aria-label={copy.searchWorkouts}
                className="h-8 w-full rounded-lg border border-border sm:w-64 bg-card pl-8 pr-7 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring [&::-webkit-search-cancel-button]:hidden"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch("")}
                  aria-label={copy.clearSearch}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:text-foreground"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>

        {workoutLogs.status === "loading" && (
          <p className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground" role="status">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            {copy.loadingWorkouts}
          </p>
        )}
        {workoutLogs.status === "error" && (
          <div role="alert" className="rounded-xl border border-border bg-card p-6 text-center shadow-sm">
            <p className="text-sm font-medium text-foreground">{copy.workoutsLoadFailed}</p>
            <button
              type="button"
              onClick={workoutLogs.reload}
              className="mt-3 text-sm font-medium text-beshaped-dark-green hover:underline"
            >
              {copy.retry}
            </button>
          </div>
        )}
        {workoutLogs.status === "ready" && list.length === 0 && (
          <EmptyState
            icon={<Dumbbell className="h-5 w-5" />}
            title={
              sessions.length === 0
                ? copy.noWorkoutsYet
                : query
                  ? copy.noSearchMatch
                  : period === "day"
                    ? copy.noWorkoutsDay
                    : period === "week"
                      ? copy.noWorkoutsWeek
                      : copy.noWorkoutsMonth
            }
            hint={sessions.length === 0 ? copy.noWorkoutsYetHint : query ? undefined : copy.noWorkoutsPeriodHint}
          />
        )}
        {list.length > 0 && (
          <ul className="space-y-3">
            {list.map((session, i) => (
              <SessionCard key={session.id} session={session} f={f} defaultOpen={i === 0 && (period === "day" || list.length === 1)} />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function setLabel(set: LoggedSet, copy: ReturnType<typeof useMessages>["clientDetail"], f: ClientFormats): string {
  if (!set.completed) return "—";
  const reps = set.reps ?? 0;
  if (set.weight && set.weight > 0) return copy.setWeightReps(f.number(set.weight), reps);
  return copy.setReps(reps);
}

function SessionCard({ session, f, defaultOpen }: { session: ClientWorkoutLog; f: ClientFormats; defaultOpen: boolean }) {
  const copy = useMessages().clientDetail;
  const [open, setOpen] = useState(defaultOpen);
  const sets = session.exercises.flatMap((e) => e.sets);
  const done = sets.filter((s) => s.completed).length;
  const day = session.day!;
  const meta = [
    ...(isProgramDay(session)
      ? [session.programName, copy.programDay(session.phaseNumber, session.weekNumber, session.dayNumber)]
      : [copy.routine]),
    session.startedAt && session.status !== "skipped" ? f.time(session.startedAt) : null,
    session.durationSeconds ? f.duration(session.durationSeconds) : null,
    sets.length ? copy.setsDone(done, sets.length) : null,
    session.totalVolume > 0 ? copy.volume(f.integer(session.totalVolume)) : null,
  ].filter(Boolean);
  const hasDetail = session.exercises.length > 0;

  return (
    <li className="overflow-hidden rounded-xl border border-border bg-card shadow-sm">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        disabled={!hasDetail}
        aria-expanded={open}
        className="flex w-full items-center gap-4 px-4 py-3 text-left transition-colors enabled:hover:bg-muted/40"
      >
        <div className="flex w-11 shrink-0 flex-col items-center rounded-lg border border-border py-1">
          <span className="text-[10px] font-medium uppercase text-muted-foreground">{f.month(day)}</span>
          <span className="text-lg font-semibold leading-none tabular-nums text-foreground">{day.getDate()}</span>
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <p className="truncate font-medium text-foreground">{session.workoutName}</p>
            <StatusBadge status={session.status} />
          </div>
          <p className="mt-0.5 truncate text-xs text-muted-foreground">{meta.join(" · ")}</p>
        </div>
        {hasDetail && (
          <ChevronDown className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} aria-hidden />
        )}
      </button>

      {open && hasDetail && (
        <div className="border-t border-border">
          {session.exercises.length > 0 && (
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-muted-foreground">
                  <th className="px-4 py-2 font-medium">{copy.exercise}</th>
                  <th className="px-4 py-2 font-medium">{copy.sets}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {session.exercises.map((exercise, i) => (
                  <tr key={i} className="align-top">
                    <td className="w-1/3 px-4 py-2.5">
                      <p className="font-medium text-foreground">{exercise.name}</p>
                      <p className="text-xs text-muted-foreground">
                        {copy.setsDone(exercise.sets.filter((s) => s.completed).length, exercise.sets.length)}
                      </p>
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="flex flex-wrap gap-1.5">
                        {exercise.sets.map((set) => (
                          <span
                            key={set.setNumber}
                            title={copy.setNumber(set.setNumber)}
                            className={cn(
                              "inline-flex items-center rounded-md border px-2 py-0.5 text-xs tabular-nums",
                              set.completed
                                ? "border-border bg-card text-foreground"
                                : "border-dashed border-border text-muted-foreground"
                            )}
                          >
                            {setLabel(set, copy, f)}
                          </span>
                        ))}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </li>
  );
}
