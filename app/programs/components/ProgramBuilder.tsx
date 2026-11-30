"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  ChevronDown,
  Copy,
  Clock,
  CopyPlus,
  ExternalLink,
  NotebookPen,
  GripVertical,
  MoreHorizontal,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { useSignedInCoach } from "@/lib/auth/AuthProvider";
import Navbar from "../../components/Navbar";
import WorkoutEditorModal, {
  ModalExercise,
} from "../../components/WorkoutEditorModal";
import PhaseDescriptionModal from "../../components/PhaseDescriptionModal";
import ConfirmModal from "../../components/ConfirmModal";
import { ProgramBuilderFooterBar } from "./ProgramBuilderFooterBar";
import {
  findUnknownExercises,
  muscleGroupOrder,
  normalizeInitialProgram,
  programHasContent,
  useProgramEditor,
  type InternalWorkout,
  type ProgramFormData,
  type WorkoutTemplate,
} from "../lib/useProgramEditor";

import { useToast } from "@/lib/toast";
import { Button, buttonVariants } from "@/components/ui/button";
const dayNames = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
/** "today at 14:05", "yesterday at 09:30" or "12 Nov at 18:00" for when a draft was last edited. */
const formatDraftTime = (ms: number) => {
  const d = new Date(ms);
  const time = d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
  const startOfDay = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((startOfDay(new Date()) - startOfDay(d)) / 86_400_000);
  if (days === 0) return `today at ${time}`;
  if (days === 1) return `yesterday at ${time}`;
  return `${d.toLocaleDateString(undefined, { day: "numeric", month: "short" })} at ${time}`;
};

/** "week 2, Wed" for a day's index within its phase. */
const dayLabel = (dayIdx: number) => `week ${Math.floor(dayIdx / 7) + 1}, ${dayNames[dayIdx % 7]}`;

export interface ProgramBuilderProps {
  initialProgram?: Partial<ProgramFormData>;
  draftKey?: string;
  submitLabel?: string;
  saving?: boolean;
  showClearButton?: boolean;
  onClear?: () => void;
  onSave: (data: ProgramFormData) => void | Promise<void>;
  backHref?: string;
  /** Open every phase card on first load (detail page). Builder keeps only phase 1 open by default. */
  defaultExpandAllPhases?: boolean;
}

export default function ProgramBuilder({
  initialProgram,
  draftKey,
  submitLabel = "Save",
  saving = false,
  showClearButton = false,
  onClear,
  onSave,
  backHref = "/programs",
  defaultExpandAllPhases = false,
}: ProgramBuilderProps) {
  const toast = useToast();
  const editor = useProgramEditor({
    initialProgram,
    draftKey,
    defaultExpandAllPhases,
  });

  const {
    program,
    setProgramName,
    setProgramDescription,
    setAccessType,
    setPrice,
    addPhase,
    deletePhase,
    updatePhaseName,
    updatePhaseDescription,
    updatePhaseDuration,
    setRestDay,
    clearDay,
    copyWeekToNext,
    duplicatePhase,
    movePhase,
    moveDay,
    pasteDay,
    dropTemplateOnDay,
    applyWorkoutEdit,
    resetProgram,
    resetToLastLoaded,
    restoredDraftAt,
    dismissDraftNotice,
    exercises,
    loadingExercises,
    exercisesError,
    reloadExercises,
    groupedExercises,
    savedTemplates,
    loadingTemplates,
    templateFetchError,
    fetchWorkoutTemplates,
    searchQuery,
    setSearchQuery,
    expandedPhases,
    togglePhase,
    selectedSlot,
    setSelectedSlot,
    selectedTemplate,
    setSelectedTemplate,
    phaseDescriptionModalIdx,
    setPhaseDescriptionModalIdx,
    phaseDescriptionDraft,
    setPhaseDescriptionDraft,
    phaseMenuOpenId,
    setPhaseMenuOpenId,
    phasePendingDeleteIdx,
    setPhasePendingDeleteIdx,
  } = editor;

  const phaseHeaderMenuRef = useRef<HTMLDivElement | null>(null);
  const [showClearAllConfirm, setShowClearAllConfirm] = useState(false);

  // Copy a week onto the next one. If the next week already has workouts or rest days, ask first (it's replaced).
  const [pendingWeekCopy, setPendingWeekCopy] = useState<{ phaseIdx: number; weekIdx: number } | null>(null);
  const doCopyWeek = (phaseIdx: number, weekIdx: number) => {
    copyWeekToNext(phaseIdx, weekIdx);
    toast.success(`Copied week ${weekIdx + 1} to week ${weekIdx + 2}.`);
  };
  const requestCopyWeek = (phaseIdx: number, weekIdx: number) => {
    const next = program.phases[phaseIdx].workouts.slice((weekIdx + 1) * 7, (weekIdx + 2) * 7);
    if (next.some((w) => w.isRestDay || !!w.workoutName)) setPendingWeekCopy({ phaseIdx, weekIdx });
    else doCopyWeek(phaseIdx, weekIdx);
  };

  useEffect(() => {
    if (phaseMenuOpenId == null) return;
    const onPointerDown = (e: PointerEvent) => {
      const el = phaseHeaderMenuRef.current;
      if (el && !el.contains(e.target as Node)) {
        setPhaseMenuOpenId(null);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [phaseMenuOpenId, setPhaseMenuOpenId]);

  // Escape closes the saved-workout preview.
  useEffect(() => {
    if (!selectedTemplate) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSelectedTemplate(null);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [selectedTemplate, setSelectedTemplate]);

  // Saved workouts: everyone's by default, or only the ones this coach made ("Mine": createdBy is their uid;
  // older workouts without a uid only show under All).
  const { uid } = useSignedInCoach();
  const [workoutOwner, setWorkoutOwner] = useState<"all" | "mine">("all");
  const filteredTemplates = useMemo(
    () =>
      savedTemplates.filter(
        (t) =>
          (workoutOwner === "all" || t.createdBy === uid) &&
          t.name.toLowerCase().includes(searchQuery.toLowerCase())
      ),
    [savedTemplates, searchQuery, workoutOwner, uid]
  );

  // Exercises a saved workout (or a planned day) points at that aren't in the exercise library: the app can't load
  // them and Save is blocked, so they're flagged as soon as they show up. Unknown until the library has loaded.
  const libraryIds = useMemo(() => new Set(exercises.map((e) => e.id)), [exercises]);
  const libraryReady = !loadingExercises && !exercisesError;
  const missingInTemplate = (t: WorkoutTemplate): string[] =>
    libraryReady
      ? (t.templateExercises || [])
          .filter((ex) => !ex.exerciseId || !libraryIds.has(ex.exerciseId))
          .map((ex) => ex.exerciseName)
      : [];

  const totalDuration = useMemo(
    () => program.phases.reduce((acc, p) => acc + p.durationWeeks, 0),
    [program.phases]
  );

  // === Handlers ===

  // While a saved workout is being dragged, every day is outlined as a drop target and the one under the
  // cursor is filled, so it's clear where it can go.
  const [draggingWorkout, setDraggingWorkout] = useState(false);
  const [dragOverDay, setDragOverDay] = useState<string | null>(null);
  const endWorkoutDrag = () => {
    setDraggingWorkout(false);
    setDragOverDay(null);
  };

  const handleTemplateDragStart = (
    e: React.DragEvent,
    template: WorkoutTemplate
  ) => {
    e.dataTransfer.setData("template", JSON.stringify(template));
    e.dataTransfer.effectAllowed = "copy";
    setDraggingWorkout(true);
  };

  // Copy a day: pick it with its copy icon, then click any number of days to paste it there. Escape or Done ends it.
  const [copiedDay, setCopiedDay] = useState<{ label: string; content: InternalWorkout } | null>(null);
  const startCopyDay = (phaseIdx: number, dayIdx: number) => {
    const day = program.phases[phaseIdx]?.workouts[dayIdx];
    if (!day) return;
    setCopiedDay({ label: day.isRestDay ? "Rest day" : day.workoutName || "Workout", content: day });
  };
  const pasteCopiedDay = (phaseIdx: number, dayIdx: number) => {
    if (!copiedDay) return;
    pasteDay(copiedDay.content, { phaseIdx, dayIdx });
  };
  useEffect(() => {
    if (!copiedDay) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setCopiedDay(null);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [copiedDay]);

  /** Start dragging a planned day (workout or rest day) to move it to another day. */
  const handleDayDragStart = (e: React.DragEvent, phaseIdx: number, dayIdx: number) => {
    e.dataTransfer.setData("day", JSON.stringify({ phaseIdx, dayIdx }));
    e.dataTransfer.effectAllowed = "move";
    setDraggingWorkout(true);
  };

  const handleDayDragOver = (e: React.DragEvent) => {
    e.preventDefault();
  };

  const handleDayDrop = (
    e: React.DragEvent,
    phaseIdx: number,
    dayIdx: number
  ) => {
    e.preventDefault();
    endWorkoutDrag();

    // A day dragged from the grid: move it here (the two days swap, so nothing is lost).
    const dayRaw = e.dataTransfer.getData("day");
    if (dayRaw) {
      try {
        const from = JSON.parse(dayRaw) as { phaseIdx: number; dayIdx: number };
        if (from.phaseIdx !== phaseIdx || from.dayIdx !== dayIdx) {
          moveDay(from, { phaseIdx, dayIdx });
        }
      } catch (err) {
        console.error("Failed to move day:", err);
      }
      return;
    }

    const templateRaw = e.dataTransfer.getData("template");
    if (!templateRaw) return;

    try {
      const template = JSON.parse(templateRaw) as WorkoutTemplate;
      dropTemplateOnDay(phaseIdx, dayIdx, template);
      const missing = missingInTemplate(template);
      if (missing.length > 0) {
        toast.error(
          `${template.name} has ${missing.length} exercise${missing.length === 1 ? "" : "s"} that ${
            missing.length === 1 ? "isn't" : "aren't"
          } in the exercise library (${missing.join(", ")}). Open the day and replace ${
            missing.length === 1 ? "it" : "them"
          } before saving.`
        );
      }
    } catch (err) {
      console.error("Failed to drop template:", err);
    }
  };

  const openWorkoutModal = (phaseIdx: number, dayIdx: number) => {
    setSelectedSlot({ phaseIdx, dayIdx });
  };

  const handleWorkoutModalClose = (result: {
    workoutName: string;
    exercises: ModalExercise[];
  }) => {
    if (selectedSlot) {
      applyWorkoutEdit(selectedSlot.phaseIdx, selectedSlot.dayIdx, result);
    }
    setSelectedSlot(null);
  };

  const openTemplateModal = (template: WorkoutTemplate) => {
    setSelectedTemplate(template);
  };

  // Unsaved work: compare with the last saved version (an existing program reloads it after each save) or, for a
  // new program, with the empty starting program.
  // Phase ids are left out: a new program's starting phase (or a phase saved without an id) gets a fresh random id
  // each time, which isn't a change the coach made.
  const hasUnsavedChanges = useMemo(() => {
    // New program: "not saved yet" once it has any real content (older drafts can differ in defaults only).
    if (initialProgram == null) return programHasContent(program);
    const comparable = (p: ProgramFormData) =>
      JSON.stringify({ ...p, phases: p.phases.map((phase) => ({ ...phase, phaseId: "" })) });
    return comparable(program) !== comparable(normalizeInitialProgram(initialProgram));
  }, [program, initialProgram]);

  // Leaving a saved program with unsaved edits asks first: closing/reloading the tab (browser prompt) and clicking
  // any link inside the app (Back to Programs, the menu). New programs keep a browser draft, so they don't ask.
  const guardLeaving = initialProgram != null && hasUnsavedChanges && !saving;
  useEffect(() => {
    if (!guardLeaving) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    const onLinkClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const link = (e.target as Element | null)?.closest?.("a[href]");
      if (!(link instanceof HTMLAnchorElement) || link.target === "_blank") return;
      const url = new URL(link.href, window.location.href);
      if (url.origin !== window.location.origin || url.pathname === window.location.pathname) return;
      if (!window.confirm("You have unsaved changes to this program. Leave without saving?")) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    document.addEventListener("click", onLinkClick, true);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      document.removeEventListener("click", onLinkClick, true);
    };
  }, [guardLeaving]);

  const handleSave = async () => {
    if (saving) return;
    const trimmedName = program.name.trim();
    if (!trimmedName) {
      toast.error("Please enter a program title before saving.");
      return;
    }
    if (
      program.accessType === "paid" &&
      (program.price == null || program.price <= 0)
    ) {
      toast.error("Enter a price above 0 for paid programs (in N$).");
      return;
    }
    // A program with no workouts at all would reach the app (and store) empty.
    if (!program.phases.some((p) => p.workouts.some((w) => !w.isRestDay && !!w.workoutName))) {
      toast.error("Add at least one workout before saving the program.");
      return;
    }
    // Every exercise must be a real library exercise: the mobile app loads them by id.
    if (loadingExercises) {
      toast.error("The exercise library is still loading. Try saving again in a moment.");
      return;
    }
    if (exercisesError) {
      toast.error("The exercise library didn't load, so the program's exercises can't be checked. Reload it, then save.");
      return;
    }
    const unknown = findUnknownExercises(program, new Set(exercises.map((e) => e.id)));
    if (unknown.length > 0) {
      const list = unknown
        .slice(0, 8)
        .map((u) => `• ${u.exerciseName} (${u.phaseName}, ${u.workoutName})`)
        .join("\n");
      const more = unknown.length > 8 ? `\n…and ${unknown.length - 8} more.` : "";
      toast.error(
        `These exercises aren't in the exercise library, so the app couldn't load them:\n\n${list}${more}\n\nReplace them with exercises from the library, then save.`
      );
      return;
    }
    try {
      await onSave({ ...program, name: trimmedName });
    } catch (err) {
      console.error("Save program failed:", err);
      const message =
        err instanceof Error ? err.message : "Something went wrong while saving.";
      toast.error(message);
    }
  };

  const handleClearClick = () => {
    if (onClear) {
      onClear();
    } else {
      resetProgram();
    }
  };

  // === Render helpers ===

  const renderSidebar = () => (
    <aside className="w-[240px] shrink-0 flex flex-col bg-card border-r border-border z-10">
      {/* Sidebar Header / Search */}
      <div className="p-4 border-b border-border space-y-3">
        <div>
          <h2 className="text-sm font-semibold text-card-foreground">Saved workouts</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Drag a workout onto a day, or click a day to build one.
          </p>
        </div>
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-muted-foreground" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="block w-full pl-10 pr-3 py-2 border-none rounded-lg bg-muted text-sm placeholder-muted-foreground focus:ring-2 focus:ring-ring focus:bg-card transition-all"
            placeholder="Search workouts…"
          />
        </div>
        <div
          role="radiogroup"
          aria-label="Whose workouts to show"
          className="flex overflow-hidden rounded-lg border border-border text-xs divide-x divide-border"
        >
          {(["all", "mine"] as const).map((value) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={workoutOwner === value}
              onClick={() => setWorkoutOwner(value)}
              className={`flex-1 py-1.5 transition-colors ${
                workoutOwner === value ? "bg-action text-white" : "bg-card text-card-foreground hover:bg-muted"
              }`}
            >
              {value === "all" ? "All" : "Mine"}
            </button>
          ))}
        </div>
      </div>

      {/* Draggable workout list */}
      <div className="flex-1 overflow-y-auto p-3 space-y-2">
        {renderAsideTemplateList()}
      </div>
    </aside>
  );

  const renderWorkoutRow = (workout: WorkoutTemplate) => {
    const missing = missingInTemplate(workout);
    const mine = workout.createdBy === uid;
    return (
      <div
        key={workout.id}
        className={`group flex items-center gap-2 bg-card border rounded-lg py-2 pl-1.5 pr-3 hover:shadow-sm cursor-grab active:cursor-grabbing transition-colors ${
          missing.length > 0 ? "border-amber-300 dark:border-amber-700" : "border-border hover:border-foreground/20"
        }`}
        draggable
        onDragStart={(e) => handleTemplateDragStart(e, workout)}
        onDragEnd={endWorkoutDrag}
        onClick={() => openTemplateModal(workout)}
        title={
          missing.length > 0
            ? `${missing.length} exercise${missing.length === 1 ? " isn't" : "s aren't"} in the exercise library: ${missing.join(", ")}`
            : "Drag onto a day, or click to preview"
        }
      >
        <GripVertical className="w-4 h-4 shrink-0 text-muted-foreground/60 group-hover:text-muted-foreground" aria-hidden />
        <div className="flex-1 min-w-0">
          <p className="text-sm font-medium text-card-foreground truncate">{workout.name}</p>
          <p className="text-xs text-muted-foreground truncate">
            {workout.exercises} {workout.exercises === 1 ? "exercise" : "exercises"}
            {mine && workoutOwner === "all" ? " · yours" : ""}
          </p>
        </div>
        {missing.length > 0 && (
          <AlertTriangle
            className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400"
            aria-label={`${missing.length} missing exercise${missing.length === 1 ? "" : "s"}`}
          />
        )}
      </div>
    );
  };

  const renderAsideTemplateList = () => (
    <>
      {loadingTemplates && (
        <div className="text-center py-3 text-muted-foreground text-sm">
          Loading saved workouts…
        </div>
      )}

      {!loadingTemplates && templateFetchError && (
        <div role="alert" className="px-2 py-6 text-center text-xs text-muted-foreground">
          <p className="text-sm font-medium text-card-foreground">{templateFetchError}</p>
          <Button variant="outline" size="sm" className="mt-3" onClick={() => void fetchWorkoutTemplates()}>
            Try again
          </Button>
        </div>
      )}

      {!loadingTemplates && filteredTemplates.length > 0 && (
        <>{filteredTemplates.map(renderWorkoutRow)}</>
      )}

      {!loadingTemplates &&
        !searchQuery.trim() &&
        savedTemplates.length === 0 &&
        !templateFetchError && (
          <div className="px-2 py-6 text-center text-xs text-muted-foreground">
            <p className="text-sm font-medium text-card-foreground">No saved workouts yet</p>
            <p className="mt-1">
              Create them under{" "}
              <Link href="/workouts" className="text-primary hover:underline">
                Workouts
              </Link>
              , or click a day to build one here.
            </p>
          </div>
        )}

      {!loadingTemplates &&
        !searchQuery.trim() &&
        workoutOwner === "mine" &&
        savedTemplates.length > 0 &&
        filteredTemplates.length === 0 &&
        !templateFetchError && (
          <div className="px-2 py-6 text-center text-xs text-muted-foreground">
            <p className="text-sm font-medium text-card-foreground">You haven&apos;t made any workouts yet</p>
            <p className="mt-1">Switch to All to see everyone&apos;s, or click a day to build one.</p>
          </div>
        )}

      {!loadingTemplates &&
        searchQuery.trim() &&
        filteredTemplates.length === 0 &&
        !templateFetchError && (
          <div className="text-center py-8 text-muted-foreground text-sm">
            No workouts match &quot;{searchQuery}&quot;
          </div>
        )}
    </>
  );

  // === Day card renderer ===

  const renderDayCard = (phaseIdx: number, globalDayIdx: number) => {
    const workout = program.phases[phaseIdx].workouts[globalDayIdx];
    if (!workout) return null;

    const hasExercises = (workout.exercises || []).length > 0;
    const missingOnDay = libraryReady
      ? (workout.exercises || []).filter((ex) => !ex.exerciseId || !libraryIds.has(ex.exerciseId)).length
      : 0;

    if (workout.isRestDay) {
      return (
        <div
          key={globalDayIdx}
          className="flex h-full flex-col gap-2"
          onDragOver={handleDayDragOver}
          onDrop={(e) => handleDayDrop(e, phaseIdx, globalDayIdx)}
        >
          <div
            className="group relative flex h-full cursor-grab flex-col items-center justify-center text-muted-foreground active:cursor-grabbing"
            draggable
            onDragStart={(e) => handleDayDragStart(e, phaseIdx, globalDayIdx)}
            onDragEnd={endWorkoutDrag}
            title="Drag to move this rest day"
          >
            <button
              type="button"
              onClick={() => startCopyDay(phaseIdx, globalDayIdx)}
              className="absolute top-0 left-0 rounded opacity-0 group-hover:opacity-100 focus-visible:opacity-100 text-muted-foreground hover:text-beshaped-dark-green transition-all"
              title="Copy this rest day to other days"
              aria-label={`Copy rest day (${dayLabel(globalDayIdx)})`}
            >
              <Copy className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => clearDay(phaseIdx, globalDayIdx)}
              className="absolute top-0 right-0 rounded opacity-0 group-hover:opacity-100 focus-visible:opacity-100 text-muted-foreground hover:text-red-500 transition-all"
              title="Remove rest day"
              aria-label={`Remove rest day (${dayLabel(globalDayIdx)})`}
            >
              <X className="w-4 h-4" />
            </button>
            <span className="text-xs text-amber-800 dark:text-amber-300">Rest day</span>
          </div>
        </div>
      );
    }

    if (!workout.workoutName) {
      return (
        <div
          key={globalDayIdx}
          className="flex flex-col gap-2"
          onDragOver={handleDayDragOver}
          onDrop={(e) => handleDayDrop(e, phaseIdx, globalDayIdx)}
        >
          {/* Empty day: a faint + until hovered. Then two separate buttons, each lighting up on its own hover:
              Add workout in BeShaped green, Rest day in amber. */}
          <div className="group/day flex h-full min-h-[92px] flex-col gap-1">
            <button
              type="button"
              onClick={() => openWorkoutModal(phaseIdx, globalDayIdx)}
              className="flex flex-1 flex-col items-center justify-center gap-1 rounded-md border border-dashed border-transparent text-xs text-muted-foreground transition-colors group-hover/day:border-border hover:!border-beshaped-dark-green hover:bg-beshaped-green/10 hover:text-beshaped-dark-green focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:hover:text-beshaped-green"
            >
              <Plus className="h-4 w-4 opacity-60 group-hover/day:opacity-100" />
              <span className="opacity-0 transition-opacity group-hover/day:opacity-100">Add workout</span>
            </button>
            <button
              type="button"
              onClick={() => setRestDay(phaseIdx, globalDayIdx)}
              className="mx-auto rounded-sm border border-transparent px-2 py-0.5 text-[11px] text-muted-foreground opacity-0 transition-all group-hover/day:opacity-100 hover:border-amber-300 hover:bg-amber-50 hover:text-amber-800 focus-visible:opacity-100 dark:hover:border-amber-700 dark:hover:bg-amber-900/30 dark:hover:text-amber-300"
            >
              Rest day
            </button>
          </div>
        </div>
      );
    }

    return (
      <div
        key={globalDayIdx}
        className="flex h-full flex-col gap-2"
        onDragOver={handleDayDragOver}
        onDrop={(e) => handleDayDrop(e, phaseIdx, globalDayIdx)}
      >
        <div
          className="group relative flex h-full flex-col cursor-pointer gap-2 active:cursor-grabbing"
          onClick={() => openWorkoutModal(phaseIdx, globalDayIdx)}
          draggable
          onDragStart={(e) => handleDayDragStart(e, phaseIdx, globalDayIdx)}
          onDragEnd={endWorkoutDrag}
          title="Click to edit · drag to move to another day"
        >
          <div className="flex justify-between">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                startCopyDay(phaseIdx, globalDayIdx);
              }}
              className="rounded opacity-0 group-hover:opacity-100 focus-visible:opacity-100 text-muted-foreground hover:text-beshaped-dark-green transition-opacity"
              title="Copy this workout to other days"
              aria-label={`Copy ${workout.workoutName} (${dayLabel(globalDayIdx)})`}
            >
              <Copy className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                clearDay(phaseIdx, globalDayIdx);
                toast.info(`Removed ${workout.workoutName} from ${dayLabel(globalDayIdx)}. Reset undoes all unsaved changes.`);
              }}
              className="rounded opacity-0 group-hover:opacity-100 focus-visible:opacity-100 text-muted-foreground hover:text-red-500 transition-opacity"
              title="Remove workout from this day"
              aria-label={`Remove ${workout.workoutName} from ${dayLabel(globalDayIdx)}`}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <p className="text-sm font-medium text-card-foreground leading-tight text-center">
            {workout.workoutName}
          </p>
          <div className="flex flex-col items-center justify-center gap-1 text-[11px] text-muted-foreground mt-auto">
            {hasExercises && (
              <span className="text-[11px] text-muted-foreground">
                {workout.exercises.length} {workout.exercises.length === 1 ? "exercise" : "exercises"}
              </span>
            )}
            {missingOnDay > 0 && (
              <span
                className="inline-flex items-center gap-1 rounded-sm bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-900 dark:bg-amber-900/40 dark:text-amber-200"
                title="Some exercises aren't in the exercise library. Click the day to replace them; Save is blocked until then."
              >
                <AlertTriangle className="h-3 w-3" />
                {missingOnDay} missing
              </span>
            )}
          </div>
        </div>
      </div>
    );
  };

  // === Phase card renderers ===

  const renderAsidePhaseCard = (
    phase: ProgramFormData["phases"][number],
    phaseIdx: number
  ) => {
    const expanded = expandedPhases.has(phase.phaseId);
    const totalDays = phase.workouts.length;

    return (
      <div
        key={phase.phaseId}
        className="flex flex-col overflow-hidden rounded-xl border border-border bg-card shadow-sm"
      >
        {/* Phase Header */}
        <div className="flex items-center justify-between border-b border-border px-4 py-2 gap-4">
          <div className="flex items-center gap-4 min-w-0 flex-1">
            <button
              type="button"
              onClick={() => togglePhase(phase.phaseId)}
              aria-expanded={expanded}
              aria-label={expanded ? `Collapse ${phase.name}` : `Expand ${phase.name}`}
              className="text-muted-foreground hover:text-primary transition-colors shrink-0"
            >
              <ChevronDown
                className={`w-5 h-5 transition-transform ${
                  expanded ? "" : "-rotate-90"
                }`}
              />
            </button>
            <div className="flex flex-row items-center gap-3 min-w-0 flex-1">
              <input
                type="text"
                value={phase.name}
                onChange={(e) => updatePhaseName(phaseIdx, e.target.value)}
                aria-label="Phase name"
                title="Click to rename the phase"
                className="text-base font-semibold text-card-foreground bg-transparent p-0 shrink-0 w-auto min-w-[6rem] max-w-[40%] border-0 border-b border-dashed border-transparent hover:border-muted-foreground/50 focus:border-beshaped-dark-green focus:outline-none focus:ring-0 transition-colors"
                placeholder="Phase name"
              />
            </div>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <div className="flex items-center gap-2 rounded-lg px-3 py-1.5 border border-border">
              <Clock className="w-3 h-3 text-muted-foreground" />
              <select
                aria-label={`Length of ${phase.name}`}
                value={phase.durationWeeks}
                onChange={(e) =>
                  updatePhaseDuration(phaseIdx, parseInt(e.target.value))
                }
                className="bg-transparent text-sm font-medium text-card-foreground border-none focus:ring-0 p-0 cursor-pointer"
              >
                {/* 1–12 weeks, plus the phase's own length if it's longer (never shrink a saved phase by accident). */}
                {Array.from({ length: Math.max(12, phase.durationWeeks) }, (_, i) => i + 1).map((num) => (
                  <option key={num} value={num}>
                    {num} {num === 1 ? "week" : "weeks"}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              onClick={() => {
                setPhaseDescriptionModalIdx(phaseIdx);
                setPhaseDescriptionDraft(phase.description || "");
              }}
              className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-sm text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
              title={phase.description?.trim() ? "Edit phase notes" : "Add phase notes"}
              aria-label={phase.description?.trim() ? `Edit notes for ${phase.name}` : `Add notes for ${phase.name}`}
            >
              <NotebookPen className="w-4 h-4" />
              {phase.description?.trim() ? "Notes" : "Add notes"}
            </button>
            <div
              className="relative"
              ref={
                phaseMenuOpenId === phase.phaseId
                  ? phaseHeaderMenuRef
                  : undefined
              }
            >
              <button
                type="button"
                aria-expanded={phaseMenuOpenId === phase.phaseId}
                aria-haspopup="menu"
                aria-label={`More options for ${phase.name}`}
                onClick={(e) => {
                  e.stopPropagation();
                  setPhaseMenuOpenId((id) =>
                    id === phase.phaseId ? null : phase.phaseId
                  );
                }}
                className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
              >
                <MoreHorizontal className="w-5 h-5" />
              </button>
              {phaseMenuOpenId === phase.phaseId && (
                <div
                  role="menu"
                  className="absolute right-0 top-full z-50 mt-1 min-w-[11rem] rounded-lg border border-border bg-card py-1 shadow-lg"
                >
                  {[
                    {
                      label: "Duplicate phase",
                      icon: Copy,
                      disabled: false,
                      run: () => {
                        duplicatePhase(phaseIdx);
                        toast.success(`Duplicated ${phase.name || "the phase"}.`);
                      },
                    },
                    { label: "Move up", icon: ArrowUp, disabled: phaseIdx === 0, run: () => movePhase(phaseIdx, -1) },
                    {
                      label: "Move down",
                      icon: ArrowDown,
                      disabled: phaseIdx === program.phases.length - 1,
                      run: () => movePhase(phaseIdx, 1),
                    },
                  ].map(({ label, icon: Icon, disabled, run }) => (
                    <button
                      key={label}
                      type="button"
                      role="menuitem"
                      disabled={disabled}
                      onClick={(e) => {
                        e.stopPropagation();
                        setPhaseMenuOpenId(null);
                        run();
                      }}
                      className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-card-foreground hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent"
                    >
                      <Icon className="h-4 w-4 shrink-0 text-muted-foreground" />
                      {label}
                    </button>
                  ))}
                  <div className="my-1 border-t border-border" role="separator" />
                  <button
                    type="button"
                    role="menuitem"
                    disabled={program.phases.length <= 1}
                    onClick={(e) => {
                      e.stopPropagation();
                      setPhaseMenuOpenId(null);
                      if (program.phases.length <= 1) {
                        toast.error("A program must have at least one phase.");
                        return;
                      }
                      setPhasePendingDeleteIdx(phaseIdx);
                    }}
                    className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent dark:disabled:hover:bg-transparent"
                  >
                    <Trash2 className="h-4 w-4 shrink-0" />
                    Delete phase
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Weekly Grid (flat, builder style) */}
        {expanded && (
          <>
            <div className="p-3">
              <div className="grid grid-cols-[3rem_repeat(7,minmax(0,1fr))] mb-1.5">
                <span aria-hidden />
                {dayNames.map((day) => (
                  <div key={day} className="text-center">
                    <span className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                      {day}
                    </span>
                  </div>
                ))}
              </div>
              <div className="overflow-hidden rounded-lg border border-border">
                {Array.from({ length: Math.ceil(totalDays / 7) }).map((_, weekIdx) => (
                  <div
                    key={weekIdx}
                    className="grid grid-cols-[3rem_repeat(7,minmax(0,1fr))] border-b border-border last:border-b-0"
                  >
                    <div className="group/week flex flex-col items-center justify-center gap-1 border-r border-border bg-muted/40 text-xs font-medium text-muted-foreground">
                      W{weekIdx + 1}
                      {weekIdx < Math.ceil(totalDays / 7) - 1 && (
                        <button
                          type="button"
                          onClick={() => requestCopyWeek(phaseIdx, weekIdx)}
                          title={`Copy week ${weekIdx + 1} to week ${weekIdx + 2}`}
                          aria-label={`Copy week ${weekIdx + 1} to week ${weekIdx + 2}`}
                          className="rounded p-1 text-muted-foreground/70 transition-colors hover:bg-beshaped-green/15 hover:text-beshaped-dark-green focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <CopyPlus className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                    {Array.from({ length: 7 }).map((__, dayIdx) => {
                      const idx = weekIdx * 7 + dayIdx;
                      if (idx >= totalDays) return <div key={idx} className="border-r border-border last:border-r-0" />;
                      const workout = phase.workouts[idx];
                      const isRest = workout?.isRestDay;
                      const hasWorkout = !!workout?.workoutName && !workout?.isRestDay;
                      const cellTint = isRest
                        ? "bg-amber-50 dark:bg-amber-900/20"
                        : hasWorkout
                          ? "bg-beshaped-green/5"
                          : "";
                      const dayKey = `${phaseIdx}-${idx}`;
                      const dropStyle = !draggingWorkout
                        ? ""
                        : dragOverDay === dayKey
                          ? "bg-beshaped-green/15 outline outline-2 -outline-offset-4 outline-beshaped-dark-green"
                          : "outline-dashed outline-2 -outline-offset-4 outline-beshaped-green/50";
                      return (
                        <div
                          key={idx}
                          className={`relative border-r border-border last:border-r-0 p-1.5 min-h-[104px] transition-colors ${cellTint} ${dropStyle}`}
                          onDragEnter={() => {
                            if (draggingWorkout) setDragOverDay(dayKey);
                          }}
                          onDragLeave={(e) => {
                            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                              setDragOverDay((k) => (k === dayKey ? null : k));
                            }
                          }}
                          onDragOver={handleDayDragOver}
                          onDrop={(e) => {
                            // The day's content handles drops on itself; this catches drops on the cell's padding.
                            if (e.target === e.currentTarget) handleDayDrop(e, phaseIdx, idx);
                            else endWorkoutDrag();
                          }}
                        >
                          {renderDayCard(phaseIdx, idx)}
                          {copiedDay && (
                            <button
                              type="button"
                              onClick={() => pasteCopiedDay(phaseIdx, idx)}
                              aria-label={`Paste ${copiedDay.label} on ${dayLabel(idx)}`}
                              className="absolute inset-1 z-10 flex items-center justify-center rounded-md border-2 border-dashed border-beshaped-green/60 bg-card/70 text-xs font-medium text-beshaped-dark-green opacity-80 backdrop-blur-[1px] transition-all hover:border-beshaped-dark-green hover:bg-beshaped-green/15 hover:opacity-100 dark:text-beshaped-green"
                            >
                              Paste
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-muted/50 px-6 py-3 border-t border-border flex items-center justify-between">
              <div className="flex gap-4 text-xs text-muted-foreground">
                <span>
                  Total Workouts:{" "}
                  {
                    phase.workouts.filter(
                      (w) => w.workoutName && !w.isRestDay
                    ).length
                  }
                </span>
              </div>
              <span className="text-xs text-muted-foreground">
                Tip: drag a day to move it, or use its copy icon to repeat it
                {phase.durationWeeks > 1 ? ". The icon under a week number copies the whole week." : "."}
              </span>
            </div>
          </>
        )}
      </div>
    );
  };

  // === Header renderer ===

  const renderAsideHeader = () => (
    // Beside the grid on wide screens; on narrower ones it sits above the grid, as two columns (settings |
    // description) so it doesn't push the week grid far down the page.
    <aside className="order-first w-full xl:order-none xl:w-[400px] shrink-0 xl:sticky xl:top-4 xl:self-start">
      <div className="grid gap-5 rounded-xl border border-border bg-card p-5 shadow-sm md:grid-cols-2 xl:grid-cols-1">
        <div className="space-y-5">
        {/* Read-only total: each phase sets its own length in its header. */}
        <div>
          <p className="block text-xs font-medium text-muted-foreground mb-1.5">Total length</p>
          <p className="text-sm text-card-foreground">
            {totalDuration} {totalDuration === 1 ? "week" : "weeks"}
            {program.phases.length > 1 && (
              <span className="text-muted-foreground">
                {" "}
                across {program.phases.length} phases
              </span>
            )}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Set each phase&apos;s length with the weeks menu on the phase.
          </p>
        </div>

        <div>
          <p className="block text-xs font-medium text-muted-foreground mb-1.5">Access</p>
          <div role="radiogroup" aria-label="Access" className="flex overflow-hidden rounded-lg border border-border divide-x divide-border">
                <button
                  type="button"
                  role="radio"
                  aria-checked={program.accessType === "free"}
                  onClick={() => setAccessType("free")}
                  className={`flex-1 px-3 py-1.5 text-sm transition-colors ${
                    program.accessType === "free"
                      ? "bg-action text-white"
                      : "bg-card text-card-foreground hover:bg-muted"
                  }`}
                >
                  Free
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={program.accessType === "assigned"}
                  onClick={() => setAccessType("assigned")}
                  className={`flex-1 px-3 py-1.5 text-sm transition-colors ${
                    program.accessType === "assigned"
                      ? "bg-action text-white"
                      : "bg-card text-card-foreground hover:bg-muted"
                  }`}
                >
                  Custom
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={program.accessType === "paid"}
                  onClick={() => setAccessType("paid")}
                  className={`flex-1 px-3 py-1.5 text-sm transition-colors ${
                    program.accessType === "paid"
                      ? "bg-action text-white"
                      : "bg-card text-card-foreground hover:bg-muted"
                  }`}
                >
                  Paid
                </button>
          </div>
          {/* What each option means (ADR 0001: the app shows free programs; the store sells paid ones). */}
          <p className="mt-2 text-xs text-muted-foreground">
            {program.accessType === "free"
              ? "Free: every client can find and start it in the app."
              : program.accessType === "paid"
                ? "Paid: sold in the BeShaped store; clients get it after buying."
                : "Custom: only clients you assign it to can see it."}
          </p>
          {program.accessType === "paid" && (
            <div className="mt-3">
              <label htmlFor="program-price" className="block text-xs font-medium text-muted-foreground mb-1.5">
                Price (N$)
              </label>
              <input
                id="program-price"
                type="number"
                min={0}
                step={0.01}
                value={program.price ?? ""}
                onChange={(e) => {
                  const val = e.target.value;
                  setPrice(val === "" ? null : Math.max(0, parseFloat(val) || 0));
                }}
                placeholder="0.00"
                className="w-full h-10 px-3 rounded-lg border border-border bg-card text-sm text-card-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring max-w-[10rem]"
              />
            </div>
          )}
        </div>
        </div>

        <div className="flex flex-col">
          <label htmlFor="program-description" className="block text-xs font-medium text-muted-foreground mb-1.5">
            Description
          </label>
          <textarea
            id="program-description"
            value={program.description}
            onChange={(e) => setProgramDescription(e.target.value)}
            rows={5}
            className="w-full flex-1 px-3 py-2 rounded-lg border border-border bg-card text-sm text-card-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring resize-y min-h-[140px] xl:min-h-[220px]"
            placeholder="Goals, focus areas, who it's for…"
          />
        </div>
      </div>
    </aside>
  );

  // === Main layout ===

  return (
    <div className="h-screen flex flex-col overflow-hidden bg-background">
      <Navbar />

      <div className="flex flex-1 overflow-hidden relative">
        {renderSidebar()}

        <main className="flex-1 overflow-y-auto bg-background scroll-smooth">
          <div className="mx-auto max-w-[1600px] p-4 flex flex-col gap-4 pb-32 ">
            <Link
              href={backHref}
              className="inline-flex self-start items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
              Back to Programs
            </Link>
            {/* Page title: the program name, edited in place (like the other pages' titles). */}
            <div className="-mt-1">
              <input
                type="text"
                aria-label="Program name"
                value={program.name}
                onChange={(e) => setProgramName(e.target.value)}
                placeholder="Untitled program"
                className="w-full max-w-3xl bg-transparent py-0.5 text-3xl font-semibold tracking-tight text-foreground placeholder:text-muted-foreground/70 focus:outline-none"
              />
              <p className="mt-1 text-sm text-muted-foreground">
                {totalDuration} {totalDuration === 1 ? "week" : "weeks"} · {program.phases.length}{" "}
                {program.phases.length === 1 ? "phase" : "phases"} ·{" "}
                {program.accessType === "paid"
                  ? program.price != null
                    ? `Paid (N$${program.price})`
                    : "Paid"
                  : program.accessType === "assigned"
                    ? "Custom"
                    : "Free"}
              </p>
            </div>
            {restoredDraftAt !== null && (
              <div
                role="status"
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card px-4 py-2.5 text-sm text-card-foreground shadow-sm"
              >
                <span>
                  We restored the program you were building
                  {restoredDraftAt > 0 ? ` (last edited ${formatDraftTime(restoredDraftAt)})` : ""}. It&apos;s only
                  saved in this browser until you click Save.
                </span>
                <div className="flex items-center gap-2">
                  <Button variant="ghost" size="sm" onClick={() => setShowClearAllConfirm(true)}>
                    Discard draft
                  </Button>
                  <Button variant="outline" size="sm" onClick={dismissDraftNotice}>
                    Keep working
                  </Button>
                </div>
              </div>
            )}
            {exercisesError && (
              <div
                role="alert"
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300"
              >
                <span>{exercisesError} You can&apos;t add exercises or save until it loads.</span>
                <button
                  type="button"
                  onClick={reloadExercises}
                  className="h-8 px-3 rounded-lg bg-red-600 text-white text-xs font-semibold hover:bg-red-700 transition-colors"
                >
                  Try again
                </button>
              </div>
            )}
            <div className="flex flex-col xl:flex-row xl:items-start gap-6">
              <div className="flex-1 min-w-0 flex flex-col gap-4">
                {copiedDay && (
                  <div
                    role="status"
                    className="sticky top-0 z-20 flex items-center justify-between gap-3 rounded-lg border border-beshaped-dark-green/40 bg-beshaped-green/10 px-4 py-2.5 text-sm text-card-foreground shadow-sm backdrop-blur"
                  >
                    <span>
                      Copying <span className="font-medium">{copiedDay.label}</span>: click any day to paste it there.
                      Press Escape or Done when you&apos;re finished.
                    </span>
                    <Button size="sm" onClick={() => setCopiedDay(null)}>
                      Done
                    </Button>
                  </div>
                )}
                {program.phases.map((phase, phaseIdx) =>
                  renderAsidePhaseCard(phase, phaseIdx)
                )}

                <button
                  onClick={addPhase}
                  type="button"
                  className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-border py-3 text-sm font-medium text-muted-foreground transition-colors hover:border-foreground/20 hover:bg-card hover:text-foreground"
                >
                  <Plus className="w-4 h-4" />
                  Add phase
                </button>
              </div>

              {renderAsideHeader()}
            </div>
          </div>
        </main>

        {/* Footer action bar (z-40 so it sits above main scroll content; modals use z-50) */}
        <ProgramBuilderFooterBar
          saving={saving}
          submitLabel={submitLabel}
          unsavedLabel={
            hasUnsavedChanges ? (initialProgram != null ? "Unsaved changes" : "Not saved yet") : undefined
          }
          onSave={() => {
            void handleSave();
          }}
          onRevertToLastLoaded={
            initialProgram != null ? resetToLastLoaded : undefined
          }
          // New programs only: on a saved program, clearing and saving would wipe it (and its clients' schedule).
          onClearAll={
            showClearButton && initialProgram == null
              ? () => setShowClearAllConfirm(true)
              : undefined
          }
        />

        <ConfirmModal
          isOpen={showClearAllConfirm}
          onClose={() => setShowClearAllConfirm(false)}
          onConfirm={async () => {
            handleClearClick();
          }}
          title="Start over?"
          message={
            <p>
              This clears everything you&apos;ve added to this new program and deletes its draft. It can&apos;t be
              undone.
            </p>
          }
          confirmLabel="Clear everything"
          confirmLoadingLabel="Clearing…"
        />

        {/* Workout Editor Modal — for day workouts */}
        {selectedSlot && (
          <WorkoutEditorModal
            isOpen={true}
            workoutName={
              program.phases[selectedSlot.phaseIdx]?.workouts[
                selectedSlot.dayIdx
              ]?.workoutName ?? ""
            }
            exercises={
              (program.phases[selectedSlot.phaseIdx]?.workouts[
                selectedSlot.dayIdx
              ]?.exercises || []).map(
                (ex): ModalExercise => ({
                  id: ex.exerciseId,
                  name: ex.exerciseName,
                  muscleGroup: "",
                  musclesInvolved: ex.musclesInvolved || [],
                  equipment: "",
                  difficulty: "",
                  sets: ex.sets,
                  repsRange: ex.repsRange,
                })
              )
            }
            groupedExercises={
              groupedExercises as unknown as Record<string, ModalExercise[]>
            }
            muscleGroupOrder={muscleGroupOrder}
            loadingExercises={loadingExercises}
            onClose={handleWorkoutModalClose}
            onCancel={() => setSelectedSlot(null)}
            onTemplateSaved={fetchWorkoutTemplates}
          />
        )}

        {/* Saved-workout preview: read-only here (renaming and deleting live on the Workouts page). */}
        {selectedTemplate && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
            <div
              role="dialog"
              aria-modal="true"
              aria-label={`Saved workout: ${selectedTemplate.name}`}
              className="w-full max-w-2xl rounded-xl border border-border bg-card shadow-2xl"
            >
              <div className="flex items-start justify-between border-b border-border px-6 py-4">
                <div className="flex-1 min-w-0 mr-4">
                  <p className="text-xs text-muted-foreground">
                    Saved workout{selectedTemplate.createdBy === uid ? " · made by you" : ""}
                  </p>
                  <h3 className="mt-1 text-xl font-semibold text-card-foreground">{selectedTemplate.name}</h3>
                  <p className="mt-2 text-xs text-muted-foreground">
                    {selectedTemplate.exercises} {selectedTemplate.exercises === 1 ? "exercise" : "exercises"} · Drag
                    it onto a day to add it to the program
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedTemplate(null)}
                  className="rounded-lg p-2 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
                  aria-label="Close workout preview"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <div className="max-h-[60vh] overflow-y-auto px-6 py-4">
                {missingInTemplate(selectedTemplate).length > 0 && (
                  <div
                    role="alert"
                    className="mb-4 flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-900/20 dark:text-amber-200"
                  >
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>
                      Some exercises are no longer in the exercise library, so the app can&apos;t load them. Fix this
                      workout on the Workouts page, or replace them after adding it to a day.
                    </span>
                  </div>
                )}

                {selectedTemplate.description?.trim() ? (
                  <p className="mb-4 text-sm text-muted-foreground">{selectedTemplate.description}</p>
                ) : null}

                {selectedTemplate.tags && selectedTemplate.tags.length > 0 ? (
                  <div className="mb-4 flex flex-wrap gap-2">
                    {selectedTemplate.tags.map((tag) => (
                      <span key={tag} className="rounded-sm bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                        {tag}
                      </span>
                    ))}
                  </div>
                ) : null}

                {selectedTemplate.templateExercises && selectedTemplate.templateExercises.length > 0 ? (
                  <div className="space-y-2">
                    {selectedTemplate.templateExercises.map((exercise, index) => {
                      const missing =
                        libraryReady && (!exercise.exerciseId || !libraryIds.has(exercise.exerciseId));
                      return (
                        <div
                          key={`${selectedTemplate.id}-${exercise.exerciseName}-${index}`}
                          className={`rounded-lg border px-3 py-2 ${
                            missing
                              ? "border-amber-300 bg-amber-50/60 dark:border-amber-700 dark:bg-amber-900/10"
                              : "border-border bg-muted/30"
                          }`}
                        >
                          <p className="text-sm font-medium text-card-foreground">
                            {index + 1}. {exercise.exerciseName}
                            {missing && (
                              <span className="ml-2 text-xs font-normal text-amber-800 dark:text-amber-300">
                                Not in exercise library
                              </span>
                            )}
                          </p>
                          <p className="mt-1 text-xs text-muted-foreground">
                            {exercise.targetSets ?? "-"} sets • {exercise.targetReps || "-"} reps
                            {exercise.restPeriod ? ` • rest ${exercise.restPeriod}` : ""}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">This workout has no exercises yet.</p>
                )}
              </div>

              <div className="flex items-center justify-between border-t border-border px-6 py-4">
                <a
                  href={`/workouts/${selectedTemplate.id}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={buttonVariants({ variant: "ghost" })}
                  title="Opens in a new tab, so this program stays open"
                >
                  <ExternalLink />
                  Edit in Workouts
                </a>
                <Button variant="outline" onClick={() => setSelectedTemplate(null)}>
                  Close
                </Button>
              </div>
            </div>
          </div>
        )}

        <ConfirmModal
          isOpen={pendingWeekCopy !== null}
          onClose={() => setPendingWeekCopy(null)}
          onConfirm={async () => {
            if (pendingWeekCopy) doCopyWeek(pendingWeekCopy.phaseIdx, pendingWeekCopy.weekIdx);
            setPendingWeekCopy(null);
          }}
          title="Replace the next week?"
          message={
            pendingWeekCopy ? (
              <p>
                Week {pendingWeekCopy.weekIdx + 2} already has workouts or rest days. Copying week{" "}
                {pendingWeekCopy.weekIdx + 1} will replace them.
              </p>
            ) : null
          }
          confirmLabel="Copy and replace"
          confirmLoadingLabel="Copying…"
        />

        <ConfirmModal
          isOpen={phasePendingDeleteIdx !== null}
          onClose={() => setPhasePendingDeleteIdx(null)}
          onConfirm={async () => {
            if (phasePendingDeleteIdx !== null) {
              deletePhase(phasePendingDeleteIdx);
              setPhasePendingDeleteIdx(null);
            }
          }}
          title="Delete phase"
          message={
            phasePendingDeleteIdx !== null ? (
              <>
                <p className="mb-1">
                  Are you sure you want to delete{" "}
                  <span className="font-semibold text-card-foreground">
                    {program.phases[phasePendingDeleteIdx]?.name.trim() ||
                      "this phase"}
                  </span>
                  ?
                </p>
                <p className="text-xs text-muted-foreground">
                  This cannot be undone.
                </p>
              </>
            ) : null
          }
          confirmLabel="Delete phase"
        />

        <PhaseDescriptionModal
          isOpen={phaseDescriptionModalIdx !== null}
          onClose={() => setPhaseDescriptionModalIdx(null)}
          title="Phase notes"
          subtitle={
            phaseDescriptionModalIdx !== null
              ? `${program.phases[phaseDescriptionModalIdx]?.name || "This phase"}: its focus and goals. Saved with the program.`
              : ""
          }
          value={phaseDescriptionDraft}
          onChange={setPhaseDescriptionDraft}
          onSave={() => {
            if (phaseDescriptionModalIdx !== null) {
              updatePhaseDescription(
                phaseDescriptionModalIdx,
                phaseDescriptionDraft
              );
              setPhaseDescriptionModalIdx(null);
            }
          }}
        />
      </div>
    </div>
  );
}
