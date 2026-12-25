"use client";

import { useCallback, useEffect, useState } from "react";
import { collection, getDocs, query, where, type DocumentData } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { requireServerResult } from "@/lib/firebase/serverResult";
import { listAssessments, type AssessmentRecord } from "@/app/assessment/lib/store";

/**
 * The client's own logs as the client page reads them: workoutLogs (every status), bodyWeightLogs and progressPhotos,
 * read the way the mobile app (beshaped-app, `bespoke-fitness/fitness/lib`) writes them. All are member data keyed by
 * `userId` = the uid; the page only loads them once the client is known to be in the coach's scope.
 *
 * What the app writes today: workouts are `in-progress` or `completed` (it never sets `skipped`), a routine log has
 * `sourceType: "routine"`, `routineName` and no program, and `notes` holds the routine's description rather than
 * anything the client typed, so the page doesn't show it.
 */

export type LogStatus = "completed" | "to-be-completed" | "in-progress" | "skipped";

export interface LoggedSet {
  setNumber: number;
  completed: boolean;
  /** null when the client left it empty. */
  reps: number | null;
  /** kg; 0 or null for bodyweight sets. */
  weight: number | null;
}

export interface LoggedExercise {
  name: string;
  order: number;
  sets: LoggedSet[];
}

export interface ClientWorkoutLog {
  id: string;
  programId: string;
  programName: string;
  workoutName: string;
  status: LogStatus;
  phaseNumber: number;
  weekNumber: number;
  dayNumber: number;
  startedAt: Date | null;
  completedAt: Date | null;
  /** The local calendar day of the session, or null for a scheduled day nobody has done yet. */
  day: Date | null;
  durationSeconds: number | null;
  exercises: LoggedExercise[];
  totalVolume: number;
}

export interface WeightEntry {
  id: string;
  date: Date;
  weight: number;
  unit: string;
}

/** A progress photo the client added in the app (`progressPhotos`). */
export interface ProgressPhoto {
  id: string;
  date: Date;
  url: string;
}

export type LoadState<T> =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; data: T };

export function toDate(value: unknown): Date | null {
  if (value == null || value === "") return null;
  if (value instanceof Date) return isNaN(value.getTime()) ? null : value;
  if (typeof value === "object" && "toDate" in value && typeof (value as { toDate: unknown }).toDate === "function") {
    return (value as { toDate: () => Date }).toDate();
  }
  if (typeof value === "string" || typeof value === "number") {
    const d = new Date(value);
    return isNaN(d.getTime()) ? null : d;
  }
  return null;
}

/** Midnight local time of the same calendar day. */
export function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

/** Monday 00:00 of the week the date falls in. */
export function startOfWeek(date: Date): Date {
  const d = startOfDay(date);
  const offset = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - offset);
  return d;
}

/** Local calendar day as YYYY-MM-DD (the key the app uses for daily logs, and the page's ?day= link). */
export function dayKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Parses a YYYY-MM-DD key back to local midnight, or null when it isn't one. */
export function parseDayKey(key: string | null): Date | null {
  const m = key?.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return isNaN(d.getTime()) ? null : d;
}

export function isSameDay(a: Date | null, b: Date | null): boolean {
  return (
    !!a && !!b && a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
  );
}

const num = (v: unknown): number | null => {
  if (v == null || v === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
};

const STATUSES: LogStatus[] = ["completed", "to-be-completed", "in-progress", "skipped"];

function exercisesFrom(data: DocumentData): LoggedExercise[] {
  const raw = Array.isArray(data.exercises) ? data.exercises : [];
  return raw
    .filter((e): e is Record<string, unknown> => Boolean(e && typeof e === "object"))
    .map((exercise, index) => {
      const sets = (Array.isArray(exercise.sets) ? exercise.sets : [])
        .filter((s): s is Record<string, unknown> => Boolean(s && typeof s === "object"))
        .map((set, setIndex) => ({
          setNumber: num(set.setNumber) ?? setIndex + 1,
          completed: Boolean(set.completed ?? set.done ?? false),
          reps: num(set.reps),
          weight: num(set.weight),
        }))
        .sort((a, b) => a.setNumber - b.setNumber);
      return {
        name: String(exercise.exerciseName ?? exercise.name ?? "Exercise"),
        order: num(exercise.order) ?? index + 1,
        sets,
      };
    })
    .sort((a, b) => a.order - b.order);
}

export function workoutLogFromDoc(id: string, data: DocumentData): ClientWorkoutLog {
  const startedAt = toDate(data.timeStartedAt);
  const completedAt = toDate(data.timeCompletedAt) ?? toDate(data.dateCompleted);
  // The app stores dateCompleted as the moment the session ended (or the day the client picked); its local date is
  // the day they trained (#50). A scheduled day that hasn't happened has none of these and stays off the calendar.
  const dayFrom = toDate(data.dateCompleted) ?? completedAt ?? startedAt;
  let status = STATUSES.includes(data.status) ? (data.status as LogStatus) : "to-be-completed";
  // Before beshaped-app#21 the app wrote a started workout as `to-be-completed` with a start time; the app still
  // reads that as in progress (`isStartedLog` in its lib/program-resume.ts), so the page does too.
  if (status === "to-be-completed" && startedAt) status = "in-progress";
  const stored = num(data.totalDuration);
  let durationSeconds = stored && stored > 0 ? stored : null;
  if (!durationSeconds && startedAt && completedAt) {
    const elapsed = (completedAt.getTime() - startedAt.getTime()) / 1000;
    if (elapsed >= 60 && elapsed <= 8 * 3600) durationSeconds = elapsed;
  }
  return {
    id,
    programId: typeof data.programId === "string" ? data.programId : "",
    programName: String(data.programName || ""),
    workoutName: String(data.workoutName || data.routineName || "Workout"),
    status,
    phaseNumber: num(data.phaseNumber) ?? 1,
    weekNumber: num(data.weekNumber) ?? 0,
    dayNumber: num(data.dayNumber) ?? 0,
    startedAt,
    completedAt,
    day: status === "to-be-completed" || !dayFrom ? null : startOfDay(dayFrom),
    durationSeconds,
    exercises: exercisesFrom(data),
    totalVolume: num(data.totalVolume) ?? 0,
  };
}

export function weightEntryFromDoc(id: string, data: DocumentData): WeightEntry | null {
  const date = toDate(data.dateOfBodyWeightRecord) ?? toDate(data.createdAt);
  const weight = num(data.weight);
  if (!date || weight == null || weight <= 0) return null;
  return {
    id,
    date,
    weight,
    unit: typeof data.weightUnit === "string" && data.weightUnit ? data.weightUnit : "kg",
  };
}

export function progressPhotoFromDoc(id: string, data: DocumentData): ProgressPhoto | null {
  const date = toDate(data.photoTakenAt) ?? toDate(data.createdAt);
  const url = typeof data.url === "string" ? data.url.trim() : "";
  return date && url ? { id, date, url } : null;
}

function useUserCollection<T>(
  clientId: string,
  name: string,
  map: (docs: { id: string; data: DocumentData }[]) => T
): LoadState<T> & { reload: () => void } {
  const [state, setState] = useState<LoadState<T>>({ status: "loading" });
  const [reloadKey, setReloadKey] = useState(0);
  const reload = useCallback(() => setReloadKey((k) => k + 1), []);

  useEffect(() => {
    let cancelled = false;
    getDocs(query(collection(db, name), where("userId", "==", clientId)))
      .then((snapshot) => {
        const docs = requireServerResult(snapshot).docs.map((d) => ({ id: d.id, data: d.data() }));
        if (!cancelled) setState({ status: "ready", data: map(docs) });
      })
      .catch((error) => {
        console.error(`Error loading ${name}:`, error);
        if (!cancelled) setState({ status: "error" });
      });
    return () => {
      cancelled = true;
    };
    // `map` is a module-level function at every call site.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clientId, name, reloadKey]);

  return { ...state, reload };
}

const mapWorkoutLogs = (docs: { id: string; data: DocumentData }[]) =>
  docs.map((d) => workoutLogFromDoc(d.id, d.data));

const mapWeightLogs = (docs: { id: string; data: DocumentData }[]) =>
  docs
    .map((d) => weightEntryFromDoc(d.id, d.data))
    .filter((e): e is WeightEntry => e !== null)
    .sort((a, b) => a.date.getTime() - b.date.getTime());

const mapProgressPhotos = (docs: { id: string; data: DocumentData }[]) =>
  docs
    .map((d) => progressPhotoFromDoc(d.id, d.data))
    .filter((p): p is ProgressPhoto => p !== null)
    .sort((a, b) => b.date.getTime() - a.date.getTime());

/** Every workoutLog of the client, in no particular order. */
export function useClientWorkoutLogs(clientId: string) {
  return useUserCollection(clientId, "workoutLogs", mapWorkoutLogs);
}

/** The client's weigh-ins, oldest first. */
export function useBodyWeightLogs(clientId: string) {
  return useUserCollection(clientId, "bodyWeightLogs", mapWeightLogs);
}

/** The client's progress photos, newest first. */
export function useProgressPhotos(clientId: string) {
  return useUserCollection(clientId, "progressPhotos", mapProgressPhotos);
}

/** The client's saved assessments, newest measuring day first. */
export function useAssessments(clientId: string): LoadState<AssessmentRecord[]> & { reload: () => void } {
  const [state, setState] = useState<LoadState<AssessmentRecord[]>>({ status: "loading" });
  const [reloadKey, setReloadKey] = useState(0);
  const reload = useCallback(() => setReloadKey((k) => k + 1), []);

  useEffect(() => {
    let cancelled = false;
    listAssessments(clientId)
      .then((data) => !cancelled && setState({ status: "ready", data }))
      .catch((error) => {
        console.error("Error loading assessments:", error);
        if (!cancelled) setState({ status: "error" });
      });
    return () => {
      cancelled = true;
    };
  }, [clientId, reloadKey]);

  return { ...state, reload };
}

/** Whether a log is a program day (it has a program and a week/day), so its "Phase · Week · Day" means something. */
export function isProgramDay(log: ClientWorkoutLog): boolean {
  return Boolean(log.programId) && log.weekNumber > 0 && log.dayNumber > 0;
}

export type StrengthMetric = "heaviestWeight" | "bestSetVolume" | "totalVolume";

export interface SessionMetrics {
  heaviestWeight: number;
  bestSetVolume: number;
  totalVolume: number;
  /** The set behind heaviestWeight, and the one behind bestSetVolume. */
  heaviestSet: LoggedSet;
  bestVolumeSet: LoggedSet;
}

/**
 * One exercise's numbers for one session, the same rule as the app's exercise screen (`metricsFromSets` in its
 * lib/exercise-progress.ts): done sets with a weight or reps; heaviest weight, best set volume (weight × reps) and
 * total volume. Null when no set counts.
 */
export function sessionMetrics(exercise: LoggedExercise): SessionMetrics | null {
  const done = exercise.sets.filter((s) => s.completed && ((s.weight ?? 0) > 0 || (s.reps ?? 0) > 0));
  if (done.length === 0) return null;
  const volume = (s: LoggedSet) => (s.weight ?? 0) * (s.reps ?? 0);
  const heaviestSet = done.reduce((best, s) => ((s.weight ?? 0) > (best.weight ?? 0) ? s : best));
  const bestVolumeSet = done.reduce((best, s) => (volume(s) > volume(best) ? s : best));
  return {
    heaviestWeight: heaviestSet.weight ?? 0,
    bestSetVolume: volume(bestVolumeSet),
    totalVolume: done.reduce((n, s) => n + volume(s), 0),
    heaviestSet,
    bestVolumeSet,
  };
}

/**
 * Weeks in a row with at least one completed workout, counting back from this week (or from last week when this
 * week has none yet): the app's week streak (`workoutStats` in its lib/workout-history.ts).
 */
export function weekStreak(logs: ClientWorkoutLog[], now: Date = new Date()): number {
  const weeks = new Set(
    logs.filter((l) => l.status === "completed" && l.day).map((l) => startOfWeek(l.day!).getTime())
  );
  const cursor = startOfWeek(now);
  if (!weeks.has(cursor.getTime())) cursor.setDate(cursor.getDate() - 7);
  let streak = 0;
  while (weeks.has(cursor.getTime())) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 7);
  }
  return streak;
}
