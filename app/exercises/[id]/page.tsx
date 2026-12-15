"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { doc, getDoc, updateDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import Sidebar from "../../components/Sidebar";
import PageHeader from "../../components/PageHeader";
import { buttonVariants } from "@/components/ui/button";
import { useMessages } from "@/lib/i18n/LocaleProvider";
import ExerciseFormPage from "../components/ExerciseFormPage";
import { resolveMuscleGroup, updatePayload, valuesFromDoc, type ExerciseFormValues } from "../lib/exerciseForm";

type Loaded =
  | { state: "loading" }
  | { state: "missing" }
  | { state: "error" }
  | { state: "ready"; values: ExerciseFormValues; muscleGroup: string };

export default function ExerciseDetailPage() {
  const t = useMessages();
  const copy = t.exercisesPage;
  const formCopy = t.exerciseForm;
  const params = useParams();
  const exerciseId = params?.id as string;
  const [loaded, setLoaded] = useState<Loaded>({ state: "loading" });
  // What's saved, for the title, breadcrumb and subtitle (not what's being typed).
  const [saved, setSaved] = useState({ name: "", muscleGroup: "", equipment: "" });

  useEffect(() => {
    if (!exerciseId) return;
    let cancelled = false;
    getDoc(doc(db, "exercises", exerciseId))
      .then((snap) => {
        if (cancelled) return;
        if (!snap.exists()) {
          setLoaded({ state: "missing" });
          return;
        }
        const data = snap.data();
        const values = valuesFromDoc(data);
        const muscleGroup = typeof data.muscleGroup === "string" ? data.muscleGroup : "";
        setSaved({ name: values.name || "Unnamed Exercise", muscleGroup, equipment: values.equipment });
        setLoaded({ state: "ready", values, muscleGroup });
      })
      .catch((err) => {
        console.error("Error fetching exercise:", err);
        if (!cancelled) setLoaded({ state: "error" });
      });
    return () => {
      cancelled = true;
    };
  }, [exerciseId]);

  if (loaded.state !== "ready") {
    const label = loaded.state === "loading" ? t.loading : copy.notFound;
    return (
      <div className="min-h-dvh bg-background">
        <Sidebar />
        <main className="lg:ml-[220px] min-h-dvh">
          <div className="w-full p-8">
            <PageHeader
              breadcrumbs={[{ label: copy.title, href: "/exercises" }, { label }]}
              title={loaded.state === "loading" ? copy.exercise : copy.notFoundTitle}
            />
            {loaded.state === "loading" ? (
              <p className="py-8 text-sm text-muted-foreground">{copy.loadingOne}</p>
            ) : (
              <div className="rounded-xl border border-border bg-card p-8 text-center shadow-sm">
                <p className="text-sm font-medium text-card-foreground">
                  {loaded.state === "missing"
                    ? copy.missing
                    : copy.loadOneFailed}
                </p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {loaded.state === "missing" ? copy.missingHint : t.common.checkConnection}
                </p>
                <Link href="/exercises" className={buttonVariants({ variant: "outline", className: "mt-4" })}>
                  {copy.back}
                </Link>
              </div>
            )}
          </div>
        </main>
      </div>
    );
  }

  const savedName = t.placeholders[saved.name] ?? saved.name;

  return (
    <ExerciseFormPage
      key={exerciseId}
      title={savedName}
      description={[
        t.workouts.groups[saved.muscleGroup] ?? t.muscles[saved.muscleGroup] ?? saved.muscleGroup,
        saved.equipment ? t.equipment[saved.equipment] ?? saved.equipment : formCopy.noEquipment,
      ]
        .filter(Boolean)
        .join(" · ")}
      breadcrumbLabel={savedName}
      initialValues={loaded.values}
      submitLabel={formCopy.saveChanges}
      savedMessage={formCopy.saved}
      mode="edit"
      onSubmit={async (values) => {
        await updateDoc(doc(db, "exercises", exerciseId), updatePayload(values, loaded.muscleGroup));
        setSaved({
          name: values.name.trim(),
          muscleGroup: resolveMuscleGroup(values, loaded.muscleGroup || "Other"),
          equipment: values.equipment,
        });
        return null;
      }}
    />
  );
}
