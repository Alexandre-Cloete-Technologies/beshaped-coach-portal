"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ExternalLink } from "lucide-react";
import Sidebar from "../../components/Sidebar";
import PageHeader from "../../components/PageHeader";
import FormSection from "../../components/FormSection";
import ConfirmModal from "../../components/ConfirmModal";
import AnatomyGifPicker from "../../components/AnatomyGifPicker";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useToast } from "@/lib/toast";
import { equipmentOptions, muscleCategoryDetails } from "@/lib/exerciseConstants";
import { sameValues, type ExerciseFormValues } from "../lib/exerciseForm";
import { useLeaveGuard } from "@/lib/useLeaveGuard";

const FORM_ID = "exercise-form";

const inputClass =
  "w-full h-10 px-3 rounded-lg border border-border bg-card text-sm text-card-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring";
const textareaClass =
  "w-full px-3 py-2 rounded-lg border border-border bg-card text-sm text-card-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring resize-y";
const labelClass = "mb-1.5 block text-xs font-medium text-muted-foreground";

/**
 * The one exercise form, used to add (/exercises/new) and to edit (/exercises/[id]) so both look and save alike.
 * `onSubmit` saves and returns where to go next (or null to stay, e.g. after editing).
 */
export default function ExerciseFormPage({
  title,
  description,
  breadcrumbLabel,
  initialValues,
  submitLabel,
  savedMessage,
  mode,
  onSubmit,
}: {
  title: string;
  description: string;
  breadcrumbLabel: string;
  initialValues: ExerciseFormValues;
  submitLabel: string;
  savedMessage: string;
  /** "create" focuses the name; "edit" keeps Save disabled until something changes. */
  mode: "create" | "edit";
  onSubmit: (values: ExerciseFormValues) => Promise<string | null>;
}) {
  const router = useRouter();
  const toast = useToast();
  const [baseline, setBaseline] = useState(initialValues);
  const [values, setValues] = useState(initialValues);
  const [saving, setSaving] = useState(false);

  const dirty = !sameValues(values, baseline);
  const guard = useLeaveGuard(dirty && !saving);
  const canSave = values.name.trim() !== "" && !saving && (mode === "create" || dirty);

  const set = <K extends keyof ExerciseFormValues>(key: K, value: ExerciseFormValues[K]) =>
    setValues((prev) => ({ ...prev, [key]: value }));

  /** One click cycles a muscle: not used → primary → secondary → not used. A muscle is never both. */
  const cycleMuscle = (muscle: string) =>
    setValues((prev) => {
      if (prev.musclesInvolved.includes(muscle)) {
        return {
          ...prev,
          musclesInvolved: prev.musclesInvolved.filter((m) => m !== muscle),
          secondaryMuscles: [...prev.secondaryMuscles, muscle],
        };
      }
      if (prev.secondaryMuscles.includes(muscle)) {
        return { ...prev, secondaryMuscles: prev.secondaryMuscles.filter((m) => m !== muscle) };
      }
      return { ...prev, musclesInvolved: [...prev.musclesInvolved, muscle] };
    });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSave) return;
    try {
      setSaving(true);
      const next = await onSubmit(values);
      toast.success(savedMessage);
      if (next) {
        guard.allowNavigation();
        router.push(next);
      } else {
        setBaseline(values);
        setSaving(false);
      }
    } catch (err) {
      console.error("Error saving exercise:", err);
      toast.error("Couldn't save the exercise. Try again.");
      setSaving(false);
    }
  };

  return (
    <div className="min-h-dvh bg-background">
      <Sidebar />

      <main className="lg:ml-[220px] min-h-dvh">
        <div className="w-full p-8">
          <PageHeader
            breadcrumbs={[{ label: "Exercises", href: "/exercises" }, { label: breadcrumbLabel }]}
            title={title}
            description={description}
            actions={
              <>
                {dirty && <span className="text-sm text-muted-foreground">Unsaved changes</span>}
                <Link href="/exercises" className={buttonVariants({ variant: "outline" })}>
                  Cancel
                </Link>
                <Button type="submit" form={FORM_ID} disabled={!canSave}>
                  {saving ? "Saving…" : submitLabel}
                </Button>
              </>
            }
          />

          <form
            id={FORM_ID}
            onSubmit={handleSubmit}
            className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]"
          >
            <div className="space-y-6">
              <FormSection
                id="basics"
                title="Basics"
                description={mode === "create" ? "Only the name is required. You can add the rest later." : undefined}
              >
                <div className="grid gap-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
                  <div>
                    <label htmlFor="exercise-name" className={labelClass}>
                      Name
                    </label>
                    <input
                      id="exercise-name"
                      type="text"
                      required
                      autoFocus={mode === "create"}
                      autoComplete="off"
                      value={values.name}
                      onChange={(e) => set("name", e.target.value)}
                      className={inputClass}
                      placeholder="e.g. Barbell Bench Press"
                    />
                  </div>
                  <div>
                    <label htmlFor="exercise-equipment" className={labelClass}>
                      Equipment
                    </label>
                    <select
                      id="exercise-equipment"
                      value={values.equipment}
                      onChange={(e) => set("equipment", e.target.value)}
                      className={inputClass}
                    >
                      <option value="">None</option>
                      {/* Keep a stored value that isn't in today's list selectable. */}
                      {values.equipment && !equipmentOptions.includes(values.equipment) && (
                        <option value={values.equipment}>{values.equipment}</option>
                      )}
                      {equipmentOptions.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="mt-4">
                  <label htmlFor="exercise-description" className={labelClass}>
                    Description
                  </label>
                  <textarea
                    id="exercise-description"
                    rows={3}
                    value={values.description}
                    onChange={(e) => set("description", e.target.value)}
                    className={textareaClass}
                    placeholder="A short summary of the exercise"
                  />
                </div>
              </FormSection>

              <FormSection
                id="muscles"
                title="Muscles worked"
                description="Click a muscle once for primary, twice for secondary, a third time to remove it."
              >
                <div className="mb-3 flex items-center gap-4 text-xs text-muted-foreground">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-2.5 rounded-[3px] bg-action" aria-hidden />
                    Primary
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className="size-2.5 rounded-[3px] border border-beshaped-dark-green bg-beshaped-green/15"
                      aria-hidden
                    />
                    Secondary
                  </span>
                </div>
                <div className="divide-y divide-border rounded-lg border border-border">
                  {muscleCategoryDetails.map(({ category, muscles }) => (
                    <div key={category} className="flex items-start gap-4 px-4 py-2.5">
                      <p className="w-24 shrink-0 pt-1 text-sm text-card-foreground">{category}</p>
                      <div className="flex flex-wrap gap-1.5">
                        {muscles.map((muscle) => {
                          const role = values.musclesInvolved.includes(muscle)
                            ? "primary"
                            : values.secondaryMuscles.includes(muscle)
                              ? "secondary"
                              : null;
                          return (
                            <button
                              key={muscle}
                              type="button"
                              onClick={() => cycleMuscle(muscle)}
                              aria-label={`${muscle}: ${role ?? "not used"}`}
                              className={cn(
                                "rounded-md border px-3 py-1 text-xs font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                                role === "primary"
                                  ? "border-action bg-action text-white"
                                  : role === "secondary"
                                    ? "border-beshaped-dark-green bg-beshaped-green/15 text-beshaped-dark-green dark:text-beshaped-green"
                                    : "border-border bg-card text-muted-foreground hover:border-foreground/20 hover:bg-muted hover:text-foreground"
                              )}
                            >
                              {muscle}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </FormSection>

              <FormSection
                id="instructions"
                title="Form instructions"
                description="Written cues for setup, posture, execution, breathing and control."
              >
                <label htmlFor="exercise-instructions" className="sr-only">
                  Form instructions
                </label>
                <textarea
                  id="exercise-instructions"
                  rows={8}
                  value={values.formTextInstructions}
                  onChange={(e) => set("formTextInstructions", e.target.value)}
                  className={textareaClass}
                  placeholder={
                    "Setup: Lie flat on the bench, feet planted, grip slightly wider than shoulders.\n\nExecution: Lower the bar to mid-chest with control, then press up."
                  }
                />
              </FormSection>
            </div>

            <div className="xl:sticky xl:top-8">
              <FormSection id="media" title="Media" description="What clients watch while doing the exercise.">
                <div>
                  <div className="mb-1.5 flex items-baseline justify-between gap-2">
                    <label htmlFor="exercise-video" className="text-xs font-medium text-muted-foreground">
                      Video URL
                    </label>
                    {/^https?:\/\//i.test(values.videoUrl.trim()) && (
                      <a
                        href={values.videoUrl.trim()}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
                      >
                        Open
                        <ExternalLink className="size-3" />
                      </a>
                    )}
                  </div>
                  <input
                    id="exercise-video"
                    type="url"
                    value={values.videoUrl}
                    onChange={(e) => set("videoUrl", e.target.value)}
                    className={inputClass}
                    placeholder="https://"
                  />
                </div>
                <div className="mt-4">
                  <p className={labelClass}>Anatomy walkthrough</p>
                  <AnatomyGifPicker
                    value={values.anatomyExerciseWalkthrough}
                    onChange={(url) => set("anatomyExerciseWalkthrough", url)}
                    label=""
                  />
                </div>
              </FormSection>
            </div>
          </form>
        </div>
      </main>

      <ConfirmModal
        isOpen={guard.pendingHref !== null}
        onClose={guard.stay}
        onConfirm={guard.leave}
        title="Discard unsaved changes?"
        message="You've made changes to this exercise that haven't been saved."
        confirmLabel="Discard changes"
        confirmLoadingLabel="Leaving…"
        cancelLabel="Keep editing"
      />
    </div>
  );
}
