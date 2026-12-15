"use client";

import { Search, Edit, Trash2, Plus } from "lucide-react";
import Sidebar from "../components/Sidebar";
import PageHeader from "../components/PageHeader";
import { buttonVariants } from "@/components/ui/button";
import Link from "next/link";
import { useEffect, useState, useMemo } from "react";
import { collection, getDocs, doc, deleteDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { requireServerResult } from "@/lib/firebase/serverResult";
import { MUSCLE_GROUP_ORDER, exerciseGroupFromDoc } from "@/lib/exerciseConstants";

import { useToast } from "@/lib/toast";
import { useMessages } from "@/lib/i18n/LocaleProvider";
interface Exercise {
  id: string;
  name: string;
  muscleGroup: string;
  musclesInvolved?: string[];
  secondaryMuscles?: string[];
  equipment: string;
  difficulty: "beginner" | "intermediate" | "advanced";
  description?: string;
  instructions?: string[];
  videoUrl?: string;
  anatomyExerciseWalkthrough?: string;
  createdAt?: Date;
}

// The shared muscle groups and grouping rule (lib/exerciseConstants).
const muscleGroupOrder: string[] = [...MUSCLE_GROUP_ORDER];

function getDisplayGroup(ex: Exercise): string {
  return muscleGroupOrder.includes(ex.muscleGroup) ? ex.muscleGroup : "Other";
}

export default function ExercisesPage() {
  const toast = useToast();
  const t = useMessages();
  const copy = t.exercisesPage;
  const groupLabels = t.workouts.groups;
  const equipmentLabels = t.equipment;
  const groupLabel = (group: string) => groupLabels[group] ?? group;
  const nameOf = (exercise: Exercise) => t.placeholders[exercise.name] ?? exercise.name;
  const [exercises, setExercises] = useState<Exercise[]>([]);
  const [loading, setLoading] = useState(true);
  // A failed load shows an error with Retry, never placeholder exercises.
  const [loadError, setLoadError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategories, setSelectedCategories] = useState<Set<string>>(() => new Set());

  // Delete exercise modal state
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deletingExercise, setDeletingExercise] = useState<Exercise | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Fetch exercises from Firebase
  useEffect(() => {
    const fetchExercises = async () => {
      try {
        setLoading(true);
        setLoadError(false);
        const exercisesCollection = collection(db, "exercises");
        const exercisesSnapshot = requireServerResult(await getDocs(exercisesCollection));
        
        const fetchedExercises: Exercise[] = exercisesSnapshot.docs.map((doc) => {
          const data = doc.data();
          // One rule for every exercise list, e.g. "Biceps" -> "Arms" (lib/exerciseConstants).
          const muscleCategory = exerciseGroupFromDoc(data as Record<string, unknown>);

          return {
            id: doc.id,
            name: data.name || "Unnamed Exercise",
            muscleGroup: muscleCategory, // Normalized category
            musclesInvolved: Array.isArray(data.musclesInvolved) ? data.musclesInvolved : (Array.isArray(data.primaryMuscles) ? data.primaryMuscles : []),
            secondaryMuscles: Array.isArray(data.secondaryMuscles) ? data.secondaryMuscles : [],
            equipment: data.equipment || "None",
            difficulty: data.difficulty || "intermediate",
            description: data.description,
            instructions: data.instructions,
            videoUrl: data.videoUrl,
            anatomyExerciseWalkthrough: data.anatomyExerciseWalkthrough || data.anatomyVideoUrl,
            createdAt: data.createdAt?.toDate ? data.createdAt.toDate() : undefined,
          };
        });
        
        setExercises(fetchedExercises);
      } catch (error) {
        console.error("Error fetching exercises:", error);
        setExercises([]);
        setLoadError(true);
      } finally {
        setLoading(false);
      }
    };

    fetchExercises();
  }, [reloadKey]);


  // Group exercises by muscle group (search + category filter match workout editor)
  const groupedExercises = useMemo(() => {
    const groups: Record<string, Exercise[]> = {};
    muscleGroupOrder.forEach((group) => {
      groups[group] = [];
    });

    const hasCategoryFilter = selectedCategories.size > 0;
    let working = hasCategoryFilter
      ? exercises.filter((ex) => selectedCategories.has(getDisplayGroup(ex)))
      : exercises;

    const q = searchQuery.trim().toLowerCase();
    if (q) {
      working = working.filter(
        (ex) =>
          ex.name.toLowerCase().includes(q) ||
          ex.muscleGroup.toLowerCase().includes(q) ||
          ex.equipment.toLowerCase().includes(q) ||
          // The words on screen too, when the portal is in Afrikaans
          (groupLabels[ex.muscleGroup] ?? "").toLowerCase().includes(q) ||
          (equipmentLabels[ex.equipment] ?? "").toLowerCase().includes(q)
      );
    }

    working.forEach((exercise) => {
      const group = getDisplayGroup(exercise);
      groups[group].push(exercise);
    });

    return groups;
  }, [exercises, searchQuery, selectedCategories, groupLabels, equipmentLabels]);

  const toggleCategory = (cat: string) => {
    setSelectedCategories((prev) => {
      const next = new Set(prev);
      if (next.has(cat)) {
        next.delete(cat);
      } else {
        next.add(cat);
      }
      return next;
    });
  };


  const openDeleteModal = (exercise: Exercise) => {
    setDeletingExercise(exercise);
    setShowDeleteModal(true);
  };

  const closeDeleteModal = () => {
    if (deleting) return;
    setShowDeleteModal(false);
    setDeletingExercise(null);
  };

  const handleDeleteExercise = async () => {
    if (!deletingExercise) return;

    try {
      setDeleting(true);
      await deleteDoc(doc(db, "exercises", deletingExercise.id));
      setExercises((prev) => prev.filter((ex) => ex.id !== deletingExercise.id));
      closeDeleteModal();
    } catch (error) {
      console.error("Error deleting exercise:", error);
      toast.error(copy.deleteFailed);
    } finally {
      setDeleting(false);
    }
  };

  // const getDifficultyBadge = (difficulty: string) => {
  //   switch (difficulty) {
  //     case "beginner":
  //       return "bg-green-50 text-green-700 dark:bg-green-900/30 dark:text-green-300";
  //     case "intermediate":
  //       return "bg-yellow-50 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-300";
  //     case "advanced":
  //       return "bg-red-50 text-red-700 dark:bg-red-900/30 dark:text-red-300";
  //     default:
  //       return "bg-muted text-muted-foreground";
  //   }
  // };

  const totalExercises = exercises.length;
  // One table, ordered by muscle group (the chips' order) and then by name.
  const visibleExercises = muscleGroupOrder.flatMap((group) =>
    [...groupedExercises[group]].sort((a, b) => a.name.localeCompare(b.name))
  );
  const filteredTotal = visibleExercises.length;
  const hasActiveFilters = Boolean(searchQuery.trim() || selectedCategories.size > 0);

  return (
    <div className="min-h-screen bg-background">
      <Sidebar />

      <main className="lg:ml-[220px] min-h-screen">
        <div className="p-4 sm:p-6 lg:p-8">
          <PageHeader
            title={copy.title}
            description={copy.count(totalExercises)}
            actions={
              <Link href="/exercises/new" className={buttonVariants()}>
                <Plus />
                {copy.add}
              </Link>
            }
          />

          {/* Toolbar */}
          <div className="bg-card p-4 rounded-xl shadow-sm border border-border mb-6 flex flex-col gap-0">
            <div className="flex flex-col md:flex-row gap-4 items-center justify-between">
              {/* Search */}
              <div className="relative flex-1 w-full md:max-w-md">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-muted-foreground" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-10 pr-4 py-2.5 bg-muted border-none rounded-lg text-sm text-foreground placeholder:text-muted-foreground focus:ring-2 focus:ring-ring focus:outline-none"
                  placeholder={copy.searchPlaceholder}
                />
              </div>
            </div>
            <div
              className="mt-3 flex flex-wrap gap-1"
              role="group"
              aria-label={copy.filterLabel}
            >
              {/* Same filter buttons as the workout builder's library: dark green when on, no counts. */}
              {[{ key: "all", label: copy.all, active: selectedCategories.size === 0 }, ...muscleGroupOrder.map((cat) => ({
                key: cat,
                label: groupLabel(cat),
                active: selectedCategories.has(cat),
              }))].map((chip) => (
                <button
                  key={chip.key}
                  type="button"
                  onClick={() => (chip.key === "all" ? setSelectedCategories(new Set()) : toggleCategory(chip.key))}
                  aria-pressed={chip.active}
                  className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    chip.active
                      ? "border-action bg-action text-white"
                      : "border-border bg-muted/50 text-foreground hover:border-foreground/20 hover:bg-muted"
                  }`}
                >
                  {chip.label}
                </button>
              ))}
            </div>
          </div>

          {/* Filter / search results info */}
          {hasActiveFilters && (
            <div className="mb-4 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
              <span>
                {copy.found(filteredTotal)}
                {searchQuery.trim() ? copy.foundMatching(searchQuery) : ""}
                {selectedCategories.size > 0
                  ? `${searchQuery.trim() ? " · " : " "}${copy.foundIn(Array.from(selectedCategories, groupLabel).join(", "))}`
                  : ""}
              </span>
              <button
                type="button"
                onClick={() => {
                  setSearchQuery("");
                  setSelectedCategories(new Set());
                }}
                className="text-primary hover:underline"
              >
                {copy.clearFilters}
              </button>
            </div>
          )}

          {/* Grouped Exercises */}
          {loading ? (
            <div className="text-center py-12 text-muted-foreground">
              {copy.loading}
            </div>
          ) : loadError ? (
            <div role="alert" className="rounded-xl border border-border bg-card p-8 text-center">
              <p className="text-sm font-medium text-card-foreground">{copy.loadFailed}</p>
              <p className="mt-1 text-sm text-muted-foreground">{t.common.checkConnection}</p>
              <button
                type="button"
                onClick={() => setReloadKey((k) => k + 1)}
                className="mt-4 h-9 px-4 rounded-lg bg-action text-white text-sm font-medium hover:bg-action-hover transition-colors"
              >
                {t.common.tryAgain}
              </button>
            </div>
          ) : exercises.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border bg-card p-8 text-center">
              <p className="text-sm font-medium text-card-foreground">{copy.noneYet}</p>
              <p className="mt-1 text-sm text-muted-foreground">
                {copy.noneYetHint}
              </p>
              <Link href="/exercises/new" className={buttonVariants({ className: "mt-4" })}>
                <Plus />
                {copy.add}
              </Link>
            </div>
          ) : (
            filteredTotal > 0 && (
              <div className="bg-card rounded-xl border border-border shadow-sm overflow-x-auto">
                <table className="w-full">
                  <thead>
                    <tr className="border-b border-border bg-muted/30">
                      <th className="text-left py-3 px-4 text-xs font-medium text-muted-foreground uppercase tracking-wider">
                        {copy.exercise}
                      </th>
                      <th className="text-left py-3 px-4 text-xs font-medium text-muted-foreground uppercase tracking-wider">
                        {copy.muscleGroup}
                      </th>
                      <th className="text-left py-3 px-4 text-xs font-medium text-muted-foreground uppercase tracking-wider">
                        {copy.equipment}
                      </th>
                      <th className="text-right py-3 px-4 text-xs font-medium text-muted-foreground uppercase tracking-wider">
                        {t.common.actions}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleExercises.map((exercise) => {
                      // Specific muscles under the name, unless they only repeat the muscle-group column.
                      const group = getDisplayGroup(exercise);
                      const muscles = (exercise.musclesInvolved ?? [])
                        .filter((m) => m.toLowerCase() !== group.toLowerCase())
                        .map((m) => t.muscles[m] ?? m)
                        .join(", ");
                      return (
                        <tr
                          key={exercise.id}
                          className="border-b border-border last:border-0 hover:bg-muted/40 transition-colors"
                        >
                          <td className="py-3 px-4">
                            <Link href={`/exercises/${exercise.id}`} className="block">
                              <div className="min-w-0">
                                <p className="text-sm font-medium text-card-foreground truncate">{nameOf(exercise)}</p>
                                {muscles && <p className="text-xs text-muted-foreground truncate">{muscles}</p>}
                              </div>
                            </Link>
                          </td>
                          <td className="py-3 px-4">
                            <Link href={`/exercises/${exercise.id}`} className="block">
                              <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-medium bg-muted text-foreground">
                                {groupLabel(group)}
                              </span>
                            </Link>
                          </td>
                          <td className="py-3 px-4">
                            <Link href={`/exercises/${exercise.id}`} className="block text-sm text-card-foreground">
                              {equipmentLabels[exercise.equipment] ?? exercise.equipment}
                            </Link>
                          </td>
                          <td className="py-3 px-4 text-right">
                            <div className="flex items-center justify-end gap-1">
                              <Link
                                href={`/exercises/${exercise.id}`}
                                className="p-2 rounded-lg text-muted-foreground hover:bg-accent hover:text-accent-foreground transition-colors"
                                title={t.common.edit}
                                aria-label={t.common.editLabel(nameOf(exercise))}
                              >
                                <Edit className="w-4 h-4" />
                              </Link>
                              <button
                                type="button"
                                onClick={() => openDeleteModal(exercise)}
                                className="p-2 rounded-lg text-muted-foreground hover:bg-red-50 hover:text-red-500 dark:hover:bg-red-900/20 transition-colors"
                                title={t.common.delete}
                                aria-label={t.common.deleteLabel(nameOf(exercise))}
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )
          )}

          {/* Empty State */}
          {!loading && !loadError && exercises.length > 0 && filteredTotal === 0 && hasActiveFilters && (
            <div className="text-center py-12">
              <p className="text-muted-foreground mb-2">
                {searchQuery.trim() && selectedCategories.size > 0
                  ? copy.noMatchBoth
                  : searchQuery.trim()
                    ? copy.noMatchSearch(searchQuery)
                    : copy.noMatchGroups(Array.from(selectedCategories, groupLabel).join(", "))}
              </p>
              <button
                type="button"
                onClick={() => {
                  setSearchQuery("");
                  setSelectedCategories(new Set());
                }}
                className="text-primary hover:underline text-sm"
              >
                {copy.clearFilters}
              </button>
            </div>
          )}
        </div>
      </main>

      {/* Delete Confirmation Modal */}
      {showDeleteModal && deletingExercise && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm">
          <div className="bg-card rounded-2xl shadow-2xl w-full max-w-md overflow-hidden border border-border">
            <div className="px-6 py-5 border-b border-border">
              <h2 className="text-lg font-semibold text-card-foreground">{copy.deleteTitle}</h2>
              <p className="text-sm text-muted-foreground mt-1">
                {t.common.deleteConfirmBefore}
                <span className="font-medium text-card-foreground">
                  &ldquo;{nameOf(deletingExercise)}&rdquo;
                </span>
                {t.common.deleteConfirmAfter}
              </p>
              <p className="text-xs text-muted-foreground mt-2">
                {t.common.cannotUndo}
              </p>
            </div>
            <div className="flex items-center justify-end gap-3 px-6 py-4 bg-muted/20">
              <button
                type="button"
                onClick={closeDeleteModal}
                disabled={deleting}
                className="h-10 px-4 rounded-lg border border-border bg-card text-xs text-card-foreground font-medium hover:bg-accent transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {t.common.cancel}
              </button>
              <button
                type="button"
                onClick={handleDeleteExercise}
                disabled={deleting}
                className="h-10 px-5 rounded-lg bg-red-600 text-white text-xs font-medium hover:bg-red-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {deleting ? t.common.deleting : copy.deleteTitle}
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
