"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowDown, ArrowUp, ArrowUpDown, Dumbbell, Edit, Eye, Search, Trash2 } from "lucide-react";
import Sidebar from "../components/Sidebar";
import PageHeader from "../components/PageHeader";
import { Button, buttonVariants } from "@/components/ui/button";
import ConfirmModal from "../components/ConfirmModal";
import { collection, deleteDoc, doc, getDocs } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useToast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { useSignedInCoach } from "@/lib/auth/AuthProvider";
import { useLocale, useMessages } from "@/lib/i18n/LocaleProvider";
import { canEditWorkout, workoutOwnerUid } from "./lib/ownership";

interface SavedWorkout {
  id: string;
  /** Empty when the workout was saved without a name; shown as "Untitled workout". */
  name: string;
  exercises: number;
  description?: string;
  /** The creating coach's uid, or null for an older, shared workout. */
  ownerUid: string | null;
}

type SortKey = "name" | "owner" | "exercises";
type Sort = { key: SortKey; dir: "asc" | "desc" };

const SORT_STORAGE_KEY = "beshaped:workouts-sort";
const DEFAULT_SORT: Sort = { key: "name", dir: "asc" };

/** The list's sort, remembered in this browser (a per-viewer convenience; never required). */
function readSort(): Sort {
  try {
    const parsed = JSON.parse(localStorage.getItem(SORT_STORAGE_KEY) ?? "null") as Sort | null;
    if (parsed && ["name", "owner", "exercises"].includes(parsed.key) && ["asc", "desc"].includes(parsed.dir)) return parsed;
  } catch {
    /* storage unavailable or corrupt */
  }
  return DEFAULT_SORT;
}

export default function WorkoutsPage() {
  const toast = useToast();
  const { uid, role } = useSignedInCoach();
  const { locale } = useLocale();
  const copy = useMessages().workouts;
  const [owner, setOwner] = useState<"all" | "mine">("all");
  const [sort, setSort] = useState<Sort>(readSort);
  const [workouts, setWorkouts] = useState<SavedWorkout[]>([]);
  const [loadingWorkouts, setLoadingWorkouts] = useState(true);
  const [fetchError, setFetchError] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");

  const [deleteTarget, setDeleteTarget] = useState<SavedWorkout | null>(null);
  // Bumped to load again (after an add, save or delete); the load lives in the effect below.
  const [reloadKey, setReloadKey] = useState(0);

  // Loads the saved-workout library; runs again when reloadKey changes.
  useEffect(() => {
    let cancelled = false;
    const fetchWorkouts = async () => {
      try {
        setLoadingWorkouts(true);
        setFetchError(false);
        const snapshot = await getDocs(collection(db, "workouts"));
        const list: SavedWorkout[] = snapshot.docs.map((workoutDoc) => {
          const data = workoutDoc.data() as Record<string, unknown>;
          return {
            id: workoutDoc.id,
            name: typeof data.name === "string" ? data.name.trim() : "",
            exercises: Array.isArray(data.exercises) ? data.exercises.length : 0,
            description: typeof data.description === "string" ? data.description : "",
            ownerUid: workoutOwnerUid(data.createdBy),
          };
        });
        if (!cancelled) setWorkouts(list);
      } catch (err) {
        console.error("Error fetching workouts:", err);
        if (!cancelled) {
          setFetchError(true);
          setWorkouts([]);
        }
      } finally {
        if (!cancelled) setLoadingWorkouts(false);
      }
    };
    void fetchWorkouts();
    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  const displayName = (w: SavedWorkout) => w.name || copy.untitledWorkout;

  /** You first, then other coaches', then shared (older) workouts. */
  const ownerRank = (w: SavedWorkout) => (w.ownerUid === uid ? 0 : w.ownerUid === null ? 2 : 1);

  const visibleWorkouts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const collator = new Intl.Collator(locale === "af" ? "af" : "en", { sensitivity: "base", numeric: true });
    const byName = (a: SavedWorkout, b: SavedWorkout) => collator.compare(displayName(a), displayName(b));
    const compare = (a: SavedWorkout, b: SavedWorkout) => {
      const primary =
        sort.key === "name" ? byName(a, b) : sort.key === "owner" ? ownerRank(a) - ownerRank(b) : a.exercises - b.exercises;
      const ordered = sort.dir === "asc" ? primary : -primary;
      // Ties (same owner, same number of exercises) always read A–Z.
      return ordered !== 0 ? ordered : byName(a, b);
    };
    return workouts
      .filter((w) => {
        if (owner === "mine" && w.ownerUid !== uid) return false;
        if (!q) return true;
        return displayName(w).toLowerCase().includes(q) || Boolean(w.description?.toLowerCase().includes(q));
      })
      .sort(compare);
    // displayName and ownerRank only read copy and uid, which are listed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workouts, searchQuery, owner, uid, sort, locale, copy]);

  const changeSort = (key: SortKey) => {
    // A new column starts in its natural order (A–Z, you first, most exercises first); the same one flips.
    const next: Sort =
      sort.key === key ? { key, dir: sort.dir === "asc" ? "desc" : "asc" } : { key, dir: key === "exercises" ? "desc" : "asc" };
    setSort(next);
    try {
      localStorage.setItem(SORT_STORAGE_KEY, JSON.stringify(next));
    } catch {
      /* not remembered; the list still sorts */
    }
  };

  const handleDeleteWorkout = async () => {
    if (!deleteTarget) return;
    const target = deleteTarget;
    try {
      await deleteDoc(doc(db, "workouts", target.id));
      toast.success(copy.deleted(displayName(target)));
      setReloadKey((k) => k + 1);
    } catch (err) {
      console.error("Error deleting workout:", err);
      toast.error(copy.deleteFailed(displayName(target)));
    }
  };

  const headerCell = "py-3 px-4 align-middle text-xs font-medium uppercase tracking-wider text-muted-foreground";

  /** A column header that sorts the list; the arrow shows the current order. */
  const sortHeader = (column: SortKey, label: string, className?: string) => {
    const active = sort.key === column;
    const Icon = !active ? ArrowUpDown : sort.dir === "asc" ? ArrowUp : ArrowDown;
    return (
      <th
        key={column}
        scope="col"
        aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}
        className={cn(headerCell, className)}
      >
        <button
          type="button"
          onClick={() => changeSort(column)}
          title={copy.sortBy(label.toLowerCase())}
          className={cn(
            "-mx-1 inline-flex items-center gap-1 rounded px-1 uppercase tracking-wider transition-colors hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            active && "text-foreground"
          )}
        >
          {label}
          <Icon className={cn("size-3.5", !active && "opacity-50")} aria-hidden />
        </button>
      </th>
    );
  };

  return (
    <div className="min-h-dvh bg-background">
      <Sidebar />

      <main className="lg:ml-[220px] min-h-dvh">
        <div className="w-full p-8">
          <PageHeader
            title={copy.title}
            description={copy.description}
            actions={
              <Link href="/workouts/create" className={buttonVariants()}>
                {copy.createWorkout}
              </Link>
            }
          />

          <div className="mb-4 flex flex-col gap-3 rounded-xl border border-border bg-card p-3 shadow-sm sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <input
                type="search"
                aria-label={copy.searchWorkouts}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="h-10 w-full rounded-lg border border-border bg-card pl-9 pr-3 text-sm text-card-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                placeholder={copy.searchWorkouts}
              />
            </div>
            <div
              role="radiogroup"
              aria-label={copy.whoseWorkouts}
              className="flex h-10 shrink-0 gap-1 rounded-lg border border-border bg-muted/50 p-1"
            >
              {(["all", "mine"] as const).map((value) => (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={owner === value}
                  onClick={() => setOwner(value)}
                  className={cn(
                    "rounded-md px-4 text-sm transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    owner === value
                      ? "bg-card font-medium text-card-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  {value === "all" ? copy.all : copy.mine}
                </button>
              ))}
            </div>
          </div>

          {loadingWorkouts ? (
            <div className="py-16 text-center text-sm text-muted-foreground">{copy.loading}</div>
          ) : fetchError ? (
            <div role="alert" className="rounded-xl border border-border bg-card p-8 text-center shadow-sm">
              <p className="text-sm font-medium text-card-foreground">{copy.loadFailedTitle}</p>
              <p className="mt-1 text-sm text-muted-foreground">{copy.loadFailedHint}</p>
              <Button variant="outline" className="mt-4" onClick={() => setReloadKey((k) => k + 1)}>
                {copy.tryAgain}
              </Button>
            </div>
          ) : visibleWorkouts.length === 0 ? (
            <div className="flex flex-col items-center px-6 py-16 text-center">
              <div className="flex h-12 w-12 items-center justify-center text-action">
                <Dumbbell className="h-6 w-6" />
              </div>
              <h2 className="mt-4 text-lg font-semibold text-card-foreground">
                {searchQuery.trim() ? copy.noMatch : owner === "mine" && workouts.length > 0 ? copy.noneOfYours : copy.noneYet}
              </h2>
              <p className="mt-1 max-w-md text-sm text-muted-foreground">
                {searchQuery.trim() ? copy.noMatchHint : copy.noneYetHint}
              </p>
              {!searchQuery.trim() && (
                <Link href="/workouts/create" className={buttonVariants({ className: "mt-6" })}>
                  {copy.createWorkout}
                </Link>
              )}
            </div>
          ) : (
            <div className="w-full overflow-x-auto rounded-xl border border-border bg-card shadow-sm">
              <table className="w-full min-w-[640px] table-fixed border-collapse text-sm">
                <thead>
                  <tr className="border-b border-border bg-muted/30 text-left">
                    {sortHeader("name", copy.name, "w-[30%]")}
                    <th scope="col" className={cn(headerCell, "w-[34%]")}>
                      {copy.descriptionColumn}
                    </th>
                    {sortHeader("owner", copy.owner, "w-[14%]")}
                    {sortHeader("exercises", copy.exercises, "w-[12%]")}
                    <th scope="col" className={cn(headerCell, "w-[10%] text-right")}>
                      {copy.actions}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {visibleWorkouts.map((w) => {
                    const name = displayName(w);
                    return (
                      <tr key={w.id} className="border-b border-border transition-colors last:border-b-0 hover:bg-muted/40">
                        <td className="py-3 px-4 align-middle">
                          <Link href={`/workouts/${w.id}`} className="font-medium text-card-foreground">
                            {name}
                          </Link>
                        </td>
                        <td className="py-3 px-4 align-middle text-muted-foreground">
                          <span className="line-clamp-2 break-words" title={w.description || undefined}>
                            {w.description?.trim() ? w.description : "—"}
                          </span>
                        </td>
                        <td className="py-3 px-4 align-middle">
                          {w.ownerUid === uid ? (
                            <span className="inline-flex items-center rounded-md bg-beshaped-green/15 px-2 py-0.5 text-xs font-medium text-beshaped-dark-green dark:text-beshaped-green">
                              {copy.you}
                            </span>
                          ) : (
                            <span className="text-sm text-muted-foreground">
                              {w.ownerUid === null ? copy.shared : copy.anotherCoach}
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 align-middle tabular-nums text-card-foreground">{w.exercises}</td>
                        <td className="py-3 px-4 align-middle text-right">
                          <div className="inline-flex items-center justify-end gap-1">
                            {canEditWorkout(w.ownerUid, uid, role) ? (
                              <>
                                <Link
                                  href={`/workouts/${w.id}`}
                                  className="rounded-lg p-2 text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
                                  title={copy.edit}
                                  aria-label={copy.editNamed(name)}
                                >
                                  <Edit className="h-4 w-4" />
                                </Link>
                                <button
                                  type="button"
                                  onClick={() => setDeleteTarget(w)}
                                  className="rounded-lg p-2 text-muted-foreground transition-colors hover:bg-red-50 hover:text-red-500 dark:hover:bg-red-900/20"
                                  title={copy.delete}
                                  aria-label={copy.deleteNamed(name)}
                                >
                                  <Trash2 className="h-4 w-4" />
                                </button>
                              </>
                            ) : (
                              <Link
                                href={`/workouts/${w.id}`}
                                className="rounded-lg p-2 text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
                                title={copy.view}
                                aria-label={copy.viewNamed(name)}
                              >
                                <Eye className="h-4 w-4" />
                              </Link>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </main>

      <ConfirmModal
        isOpen={deleteTarget !== null}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDeleteWorkout}
        title={copy.deleteTitle}
        message={
          deleteTarget ? (
            <>
              <p className="mb-1">
                {copy.deleteQuestion}{" "}
                <span className="font-semibold text-card-foreground">{displayName(deleteTarget)}</span>?
              </p>
              <p className="text-xs text-muted-foreground">{copy.deleteCopiesNote}</p>
            </>
          ) : null
        }
        confirmLabel={copy.delete}
        cancelLabel={copy.cancel}
      />
    </div>
  );
}
