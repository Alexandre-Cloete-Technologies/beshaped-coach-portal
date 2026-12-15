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
import { useLocale, useMessages } from "@/lib/i18n/LocaleProvider";
import type { Messages } from "@/lib/i18n/messages";

type ProgramCopy = Messages["programs"];

/** "today at 14:05", "yesterday at 09:30" or "12 Nov at 18:00" for when a draft was last edited. */
const formatDraftTime = (ms: number, copy: ProgramCopy, locale: string) => {
  const d = new Date(ms);
  const time = d.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });
  const startOfDay = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((startOfDay(new Date()) - startOfDay(d)) / 86_400_000);
  if (days === 0) return copy.draftToday(time);
  if (days === 1) return copy.draftYesterday(time);
  return copy.draftOn(d.toLocaleDateString(locale, { day: "numeric", month: "short" }), time);
};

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
  submitLabel,
  saving = false,
  showClearButton = false,
  onClear,
  onSave,
  backHref = "/programs",
  defaultExpandAllPhases = false,
}: ProgramBuilderProps) {
  const toast = useToast();
  const copy = useMessages().programs;
  const { locale } = useLocale();
  const dayNames = copy.weekdays;
  /** "week 2, Wed" for a day's index within its phase. */
  const dayLabel = (dayIdx: number) => copy.dayLabel(Math.floor(dayIdx / 7) + 1, dayNames[dayIdx % 7]);
  const editor = useProgramEditor({
    initialProgram,
    draftKey,
    defaultExpandAllPhases,
    phaseName: copy.phaseName,
    copyName: copy.copyName,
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
    toast.success(copy.copiedWeek(weekIdx + 1, weekIdx + 2));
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
    setCopiedDay({ label: day.isRestDay ? copy.restDay : day.workoutName || copy.workout, content: day });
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
        toast.error(copy.templateMissing(template.name, missing.length, missing.join(", ")));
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
  const leaveMessage = copy.leaveUnsaved;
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
      if (!window.confirm(leaveMessage)) {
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
  }, [guardLeaving, leaveMessage]);

  const handleSave = async () => {
    if (saving) return;
    const trimmedName = program.name.trim();
    if (!trimmedName) {
      toast.error(copy.needTitle);
      return;
    }
    if (
      program.accessType === "paid" &&
      (program.price == null || program.price <= 0)
    ) {
      toast.error(copy.needPrice);
      return;
    }
    // A program with no workouts at all would reach the app (and store) empty.
    if (!program.phases.some((p) => p.workouts.some((w) => !w.isRestDay && !!w.workoutName))) {
      toast.error(copy.needWorkout);
      return;
    }
    // Every exercise must be a real library exercise: the mobile app loads them by id.
    if (loadingExercises) {
      toast.error(copy.libraryStillLoading);
      return;
    }
    if (exercisesError) {
      toast.error(copy.libraryNotLoaded);
      return;
    }
    const unknown = findUnknownExercises(program, new Set(exercises.map((e) => e.id)));
    if (unknown.length > 0) {
      const list = unknown
        .slice(0, 8)
        .map((u) => `• ${u.exerciseName} (${u.phaseName}, ${u.workoutName})`)
        .join("\n");
      const more = unknown.length > 8 ? `\n${copy.unknownMore(unknown.length - 8)}` : "";
      toast.error(`${copy.unknownIntro}\n\n${list}${more}\n\n${copy.unknownOutro}`);
      return;
    }
    try {
      await onSave({ ...program, name: trimmedName });
    } catch (err) {
      console.error("Save program failed:", err);
      const message =
        err instanceof Error ? err.message : copy.saveFailedGeneric;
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
          <h2 className="text-sm font-semibold text-card-foreground">{copy.savedWorkouts}</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {copy.savedWorkoutsHint}
          </p>
        </div>
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-muted-foreground" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="block w-full pl-10 pr-3 py-2 border-none rounded-lg bg-muted text-sm placeholder-muted-foreground focus:ring-2 focus:ring-ring focus:bg-card transition-all"
            placeholder={copy.searchWorkouts}
          />
        </div>
        <div
          role="radiogroup"
          aria-label={copy.whoseWorkouts}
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
              {value === "all" ? copy.all : copy.mine}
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
            ? copy.missingInLibrary(missing.length, missing.join(", "))
            : copy.dragOrPreview
        }
      >
        <GripVertical className="w-4 h-4 shrink-0 text-muted-foreground/60 group-hover:text-muted-foreground" aria-hidden />
        <div className="flex-1 min-w-0">
          <p className="text-sm font-medium text-card-foreground truncate">{workout.name}</p>
          <p className="text-xs text-muted-foreground truncate">
            {copy.exerciseCount(workout.exercises)}
            {mine && workoutOwner === "all" ? copy.yours : ""}
          </p>
        </div>
        {missing.length > 0 && (
          <AlertTriangle
            className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400"
            aria-label={copy.missingCount(missing.length)}
          />
        )}
      </div>
    );
  };

  const renderAsideTemplateList = () => (
    <>
      {loadingTemplates && (
        <div className="text-center py-3 text-muted-foreground text-sm">
          {copy.loadingWorkouts}
        </div>
      )}

      {!loadingTemplates && templateFetchError && (
        <div role="alert" className="px-2 py-6 text-center text-xs text-muted-foreground">
          <p className="text-sm font-medium text-card-foreground">{copy.workoutsLoadFailed}</p>
          <Button variant="outline" size="sm" className="mt-3" onClick={() => void fetchWorkoutTemplates()}>
            {copy.tryAgain}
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
            <p className="text-sm font-medium text-card-foreground">{copy.noSavedWorkouts}</p>
            <p className="mt-1">
              {copy.noSavedWorkoutsBefore}
              <Link href="/workouts" className="text-primary hover:underline">
                {copy.workoutsLink}
              </Link>
              {copy.noSavedWorkoutsAfter}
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
            <p className="text-sm font-medium text-card-foreground">{copy.noneOfYours}</p>
            <p className="mt-1">{copy.noneOfYoursHint}</p>
          </div>
        )}

      {!loadingTemplates &&
        searchQuery.trim() &&
        filteredTemplates.length === 0 &&
        !templateFetchError && (
          <div className="text-center py-8 text-muted-foreground text-sm">
            {copy.noMatch(searchQuery)}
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
            title={copy.dragRestDay}
          >
            <button
              type="button"
              onClick={() => startCopyDay(phaseIdx, globalDayIdx)}
              className="absolute top-0 left-0 rounded opacity-0 group-hover:opacity-100 focus-visible:opacity-100 text-muted-foreground hover:text-beshaped-dark-green transition-all"
              title={copy.copyRestDay}
              aria-label={copy.copyRestDayLabel(dayLabel(globalDayIdx))}
            >
              <Copy className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => clearDay(phaseIdx, globalDayIdx)}
              className="absolute top-0 right-0 rounded opacity-0 group-hover:opacity-100 focus-visible:opacity-100 text-muted-foreground hover:text-red-500 transition-all"
              title={copy.removeRestDay}
              aria-label={copy.removeRestDayLabel(dayLabel(globalDayIdx))}
            >
              <X className="w-4 h-4" />
            </button>
            <span className="text-xs text-amber-800 dark:text-amber-300">{copy.restDay}</span>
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
              <span className="opacity-0 transition-opacity group-hover/day:opacity-100">{copy.addWorkout}</span>
            </button>
            <button
              type="button"
              onClick={() => setRestDay(phaseIdx, globalDayIdx)}
              className="mx-auto rounded-sm border border-transparent px-2 py-0.5 text-[11px] text-muted-foreground opacity-0 transition-all group-hover/day:opacity-100 hover:border-amber-300 hover:bg-amber-50 hover:text-amber-800 focus-visible:opacity-100 dark:hover:border-amber-700 dark:hover:bg-amber-900/30 dark:hover:text-amber-300"
            >
              {copy.restDay}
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
          title={copy.dayHint}
        >
          <div className="flex justify-between">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                startCopyDay(phaseIdx, globalDayIdx);
              }}
              className="rounded opacity-0 group-hover:opacity-100 focus-visible:opacity-100 text-muted-foreground hover:text-beshaped-dark-green transition-opacity"
              title={copy.copyWorkout}
              aria-label={copy.copyWorkoutLabel(workout.workoutName, dayLabel(globalDayIdx))}
            >
              <Copy className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                clearDay(phaseIdx, globalDayIdx);
                toast.info(copy.removedWorkout(workout.workoutName ?? "", dayLabel(globalDayIdx)));
              }}
              className="rounded opacity-0 group-hover:opacity-100 focus-visible:opacity-100 text-muted-foreground hover:text-red-500 transition-opacity"
              title={copy.removeWorkout}
              aria-label={copy.removeWorkoutLabel(workout.workoutName, dayLabel(globalDayIdx))}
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
                {copy.exerciseCount(workout.exercises.length)}
              </span>
            )}
            {missingOnDay > 0 && (
              <span
                className="inline-flex items-center gap-1 rounded-sm bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-900 dark:bg-amber-900/40 dark:text-amber-200"
                title={copy.missingOnDayHint}
              >
                <AlertTriangle className="h-3 w-3" />
                {copy.missingOnDay(missingOnDay)}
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
              aria-label={expanded ? copy.collapsePhase(phase.name) : copy.expandPhase(phase.name)}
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
                aria-label={copy.phaseNameLabel}
                title={copy.renamePhase}
                className="text-base font-semibold text-card-foreground bg-transparent p-0 shrink-0 w-auto min-w-[6rem] max-w-[40%] border-0 border-b border-dashed border-transparent hover:border-muted-foreground/50 focus:border-beshaped-dark-green focus:outline-none focus:ring-0 transition-colors"
                placeholder={copy.phaseNameLabel}
              />
            </div>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <div className="flex items-center gap-2 rounded-lg px-3 py-1.5 border border-border">
              <Clock className="w-3 h-3 text-muted-foreground" />
              <select
                aria-label={copy.lengthOf(phase.name)}
                value={phase.durationWeeks}
                onChange={(e) =>
                  updatePhaseDuration(phaseIdx, parseInt(e.target.value))
                }
                className="bg-transparent text-sm font-medium text-card-foreground border-none focus:ring-0 p-0 cursor-pointer"
              >
                {/* 1–12 weeks, plus the phase's own length if it's longer (never shrink a saved phase by accident). */}
                {Array.from({ length: Math.max(12, phase.durationWeeks) }, (_, i) => i + 1).map((num) => (
                  <option key={num} value={num}>
                    {copy.weekCount(num)}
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
              title={phase.description?.trim() ? copy.editNotesTitle : copy.addNotesTitle}
              aria-label={phase.description?.trim() ? copy.editNotesFor(phase.name) : copy.addNotesFor(phase.name)}
            >
              <NotebookPen className="w-4 h-4" />
              {phase.description?.trim() ? copy.notes : copy.addNotes}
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
                aria-label={copy.moreOptions(phase.name)}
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
                      label: copy.duplicatePhase,
                      icon: Copy,
                      disabled: false,
                      run: () => {
                        duplicatePhase(phaseIdx);
                        toast.success(copy.duplicated(phase.name || copy.thePhase));
                      },
                    },
                    { label: copy.moveUp, icon: ArrowUp, disabled: phaseIdx === 0, run: () => movePhase(phaseIdx, -1) },
                    {
                      label: copy.moveDown,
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
                        toast.error(copy.needOnePhase);
                        return;
                      }
                      setPhasePendingDeleteIdx(phaseIdx);
                    }}
                    className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent dark:disabled:hover:bg-transparent"
                  >
                    <Trash2 className="h-4 w-4 shrink-0" />
                    {copy.deletePhase}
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
                      {copy.weekShort(weekIdx + 1)}
                      {weekIdx < Math.ceil(totalDays / 7) - 1 && (
                        <button
                          type="button"
                          onClick={() => requestCopyWeek(phaseIdx, weekIdx)}
                          title={copy.copyWeek(weekIdx + 1, weekIdx + 2)}
                          aria-label={copy.copyWeek(weekIdx + 1, weekIdx + 2)}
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
                              aria-label={copy.pasteOn(copiedDay.label, dayLabel(idx))}
                              className="absolute inset-1 z-10 flex items-center justify-center rounded-md border-2 border-dashed border-beshaped-green/60 bg-card/70 text-xs font-medium text-beshaped-dark-green opacity-80 backdrop-blur-[1px] transition-all hover:border-beshaped-dark-green hover:bg-beshaped-green/15 hover:opacity-100 dark:text-beshaped-green"
                            >
                              {copy.paste}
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
                  {copy.totalWorkouts(phase.workouts.filter((w) => w.workoutName && !w.isRestDay).length)}
                </span>
              </div>
              <span className="text-xs text-muted-foreground">
                {copy.tip}
                {phase.durationWeeks > 1 ? copy.tipWeek : ""}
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
          <p className="block text-xs font-medium text-muted-foreground mb-1.5">{copy.totalLength}</p>
          <p className="text-sm text-card-foreground">
            {copy.weekCount(totalDuration)}
            {program.phases.length > 1 && (
              <span className="text-muted-foreground"> {copy.acrossPhases(program.phases.length)}</span>
            )}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            {copy.lengthHint}
          </p>
        </div>

        <div>
          <p className="block text-xs font-medium text-muted-foreground mb-1.5">{copy.access}</p>
          <div role="radiogroup" aria-label={copy.access} className="flex overflow-hidden rounded-lg border border-border divide-x divide-border">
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
                  {copy.free}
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
                  {copy.custom}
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
                  {copy.paid}
                </button>
          </div>
          {/* What each option means (ADR 0001: the app shows free programs; the store sells paid ones). */}
          <p className="mt-2 text-xs text-muted-foreground">
            {program.accessType === "free"
              ? copy.freeHint
              : program.accessType === "paid"
                ? copy.paidHint
                : copy.customHint}
          </p>
          {program.accessType === "paid" && (
            <div className="mt-3">
              <label htmlFor="program-price" className="block text-xs font-medium text-muted-foreground mb-1.5">
                {copy.price}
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
            {copy.description}
          </label>
          <textarea
            id="program-description"
            value={program.description}
            onChange={(e) => setProgramDescription(e.target.value)}
            rows={5}
            className="w-full flex-1 px-3 py-2 rounded-lg border border-border bg-card text-sm text-card-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring resize-y min-h-[140px] xl:min-h-[220px]"
            placeholder={copy.descriptionPlaceholder}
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
              {copy.backToPrograms}
            </Link>
            {/* Page title: the program name, edited in place (like the other pages' titles). */}
            <div className="-mt-1">
              <input
                type="text"
                aria-label={copy.programName}
                value={program.name}
                onChange={(e) => setProgramName(e.target.value)}
                placeholder={copy.untitledProgram}
                className="w-full max-w-3xl bg-transparent py-0.5 text-4xl font-normal tracking-tight text-foreground placeholder:text-muted-foreground/70 focus:outline-none"
              />
              <p className="mt-1 text-sm text-muted-foreground">
                {copy.weekCount(totalDuration)} · {copy.phaseCount(program.phases.length)} ·{" "}
                {program.accessType === "paid"
                  ? program.price != null
                    ? copy.paidWithPrice(program.price)
                    : copy.paid
                  : program.accessType === "assigned"
                    ? copy.custom
                    : copy.free}
              </p>
            </div>
            {restoredDraftAt !== null && (
              <div
                role="status"
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card px-4 py-2.5 text-sm text-card-foreground shadow-sm"
              >
                <span>
                  {copy.restoredDraft}
                  {restoredDraftAt > 0 ? copy.restoredDraftWhen(formatDraftTime(restoredDraftAt, copy, locale)) : ""}
                  {copy.restoredDraftNote}
                </span>
                <div className="flex items-center gap-2">
                  <Button variant="ghost" size="sm" onClick={() => setShowClearAllConfirm(true)}>
                    {copy.discardDraft}
                  </Button>
                  <Button variant="outline" size="sm" onClick={dismissDraftNotice}>
                    {copy.keepWorking}
                  </Button>
                </div>
              </div>
            )}
            {exercisesError && (
              <div
                role="alert"
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300"
              >
                <span>
                  {copy.libraryFailed} {copy.libraryFailedBlocks}
                </span>
                <button
                  type="button"
                  onClick={reloadExercises}
                  className="h-8 px-3 rounded-lg bg-red-600 text-white text-xs font-semibold hover:bg-red-700 transition-colors"
                >
                  {copy.tryAgain}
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
                      {copy.copyingBefore}
                      <span className="font-medium">{copiedDay.label}</span>
                      {copy.copyingAfter}
                    </span>
                    <Button size="sm" onClick={() => setCopiedDay(null)}>
                      {copy.done}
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
                  {copy.addPhase}
                </button>
              </div>

              {renderAsideHeader()}
            </div>
          </div>
        </main>

        {/* Footer action bar (z-40 so it sits above main scroll content; modals use z-50) */}
        <ProgramBuilderFooterBar
          saving={saving}
          submitLabel={submitLabel ?? (initialProgram != null ? copy.saveChanges : copy.save)}
          unsavedLabel={
            hasUnsavedChanges ? (initialProgram != null ? copy.unsavedChanges : copy.notSavedYet) : undefined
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
          title={copy.startOverTitle}
          message={<p>{copy.startOverMessage}</p>}
          confirmLabel={copy.clearEverything}
          confirmLoadingLabel={copy.clearing}
          cancelLabel={copy.cancel}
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
              aria-label={copy.previewLabel(selectedTemplate.name)}
              className="w-full max-w-2xl rounded-xl border border-border bg-card shadow-2xl"
            >
              <div className="flex items-start justify-between border-b border-border px-6 py-4">
                <div className="flex-1 min-w-0 mr-4">
                  <p className="text-xs text-muted-foreground">
                    {copy.savedWorkout}
                    {selectedTemplate.createdBy === uid ? copy.madeByYou : ""}
                  </p>
                  <h3 className="mt-1 text-xl font-semibold text-card-foreground">{selectedTemplate.name}</h3>
                  <p className="mt-2 text-xs text-muted-foreground">
                    {copy.exerciseCount(selectedTemplate.exercises)} · {copy.previewHint}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedTemplate(null)}
                  className="rounded-lg p-2 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
                  aria-label={copy.closePreview}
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
                    <span>{copy.previewMissing}</span>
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
                                {copy.notInLibrary}
                              </span>
                            )}
                          </p>
                          <p className="mt-1 text-xs text-muted-foreground">
                            {copy.setsReps(String(exercise.targetSets ?? "-"), exercise.targetReps || "-")}
                            {exercise.restPeriod ? copy.rest(exercise.restPeriod) : ""}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">{copy.noExercises}</p>
                )}
              </div>

              <div className="flex items-center justify-between border-t border-border px-6 py-4">
                <a
                  href={`/workouts/${selectedTemplate.id}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={buttonVariants({ variant: "ghost" })}
                  title={copy.opensInNewTab}
                >
                  <ExternalLink />
                  {copy.editInWorkouts}
                </a>
                <Button variant="outline" onClick={() => setSelectedTemplate(null)}>
                  {copy.close}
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
          title={copy.replaceWeekTitle}
          message={
            pendingWeekCopy ? (
              <p>{copy.replaceWeekMessage(pendingWeekCopy.weekIdx + 1, pendingWeekCopy.weekIdx + 2)}</p>
            ) : null
          }
          confirmLabel={copy.copyAndReplace}
          confirmLoadingLabel={copy.copyingWeek}
          cancelLabel={copy.cancel}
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
          title={copy.deletePhase}
          message={
            phasePendingDeleteIdx !== null ? (
              <>
                <p className="mb-1">
                  {copy.deletePhaseBefore}
                  <span className="font-semibold text-card-foreground">
                    {program.phases[phasePendingDeleteIdx]?.name.trim() || copy.thisPhase}
                  </span>
                  {copy.deletePhaseAfter}
                </p>
                <p className="text-xs text-muted-foreground">{copy.cannotUndo}</p>
              </>
            ) : null
          }
          confirmLabel={copy.deletePhase}
          cancelLabel={copy.cancel}
        />

        <PhaseDescriptionModal
          isOpen={phaseDescriptionModalIdx !== null}
          onClose={() => setPhaseDescriptionModalIdx(null)}
          title={copy.phaseNotes}
          subtitle={
            phaseDescriptionModalIdx !== null
              ? copy.phaseNotesSubtitle(program.phases[phaseDescriptionModalIdx]?.name || copy.thisPhaseCapital)
              : ""
          }
          placeholder={copy.phaseNotesPlaceholder}
          cancelLabel={copy.cancel}
          doneLabel={copy.done}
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
