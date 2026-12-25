"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { doc, getDoc, updateDoc } from "firebase/firestore";
import { useParams } from "next/navigation";
import { db } from "@/lib/firebase";
import { useSignedInCoach } from "@/lib/auth/AuthProvider";
import { useToast } from "@/lib/toast";
import { useMessages } from "@/lib/i18n/LocaleProvider";
import { Button, buttonVariants } from "@/components/ui/button";
import ConfirmModal from "../../components/ConfirmModal";
import Navbar from "../../components/Navbar";
import ProgramBuilder from "../components/ProgramBuilder";
import {
  normalizeInitialProgram,
  toFirestorePayload,
  type ProgramFormData,
} from "../lib/useProgramEditor";
import {
  findLoggedClientsOnRemovedDays,
  syncWorkoutLogsForProgramChange,
  WorkoutLogSyncError,
  type AffectedClient,
} from "../lib/workoutLogSync";

/** Clients named in the warning; the rest are counted. */
const NAMED_CLIENTS = 5;

export default function ProgramDetailPage() {
  const params = useParams();
  const programId = (params?.id as string) || "";
  // A new id remounts the content, so it never shows the previous program (or a mismatched id) while the
  // next one loads.
  return <ProgramDetail key={programId} programId={programId} />;
}

function ProgramDetail({ programId }: { programId: string }) {
  const { uid, role } = useSignedInCoach();
  const toast = useToast();
  const t = useMessages();
  const copy = t.programs;

  // The last version saved to Firestore (and synced to clients' workout logs). The editor compares against it.
  const [program, setProgram] = useState<ProgramFormData | null>(null);
  const [loading, setLoading] = useState(true);
  // "not-found": the program doesn't exist (deleted, or a wrong link). "failed": it couldn't be loaded, usually no
  // connection (offline, getDoc throws), so the page offers Try again.
  const [error, setError] = useState<"not-found" | "failed" | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [saving, setSaving] = useState(false);
  // A save that removes days clients already logged, waiting for the coach's OK. Nothing is written yet.
  const [pendingSave, setPendingSave] = useState<{ data: ProgramFormData; clients: AffectedClient[] } | null>(null);

  useEffect(() => {
    const fetchProgram = async () => {
      if (!programId) return;

      try {
        const programDoc = await getDoc(doc(db, "programs", programId));

        if (programDoc.exists()) {
          const data = programDoc.data() as Record<string, unknown>;
          const parsed = normalizeInitialProgram({
            id: programDoc.id,
            name: (data.name as string) || "Untitled Program",
            description: (data.description as string) || "",
            accessType:
              (data.accessType as ProgramFormData["accessType"]) || "free",
            price: (data.price as number | null) ?? null,
            phases: Array.isArray(data.phases)
              ? (data.phases as ProgramFormData["phases"])
              : [],
          });

          setProgram(parsed);
          setError(null);
        } else {
          setError("not-found");
        }
      } catch (err) {
        console.error("Error fetching program:", err);
        setError("failed");
      } finally {
        setLoading(false);
      }
    };

    fetchProgram();
  }, [programId, reloadKey]);

  const retryLoad = () => {
    setError(null);
    setLoading(true);
    setReloadKey((k) => k + 1);
  };

  const handleSave = async (data: ProgramFormData) => {
    if (!programId || !program) {
      toast.error(copy.notLoaded);
      return;
    }
    setSaving(true);
    try {
      const clients = await findLoggedClientsOnRemovedDays(program, data, doc(db, "programs", programId), { uid, role });
      if (clients.length > 0) {
        setPendingSave({ data, clients });
        setSaving(false);
        return;
      }
    } catch (err) {
      console.error("Error checking clients' logged workouts:", err);
      toast.error(copy.saveFailed);
      setSaving(false);
      return;
    }
    await writeProgram(program, data);
  };

  const writeProgram = async (previous: ProgramFormData, data: ProgramFormData) => {
    setSaving(true);
    try {
      const programRef = doc(db, "programs", programId);
      await updateDoc(programRef, toFirestorePayload(data));
      // Bring clients' open workout logs in line. If this fails, `program` stays the old version on purpose: the
      // editor keeps showing unsaved changes, and saving again re-runs the update from the old version.
      await syncWorkoutLogsForProgramChange(previous, data, programRef, { uid, role });
      setProgram(data);
      toast.success(copy.saved);
    } catch (err) {
      console.error("Error saving program:", err);
      if (err instanceof WorkoutLogSyncError) {
        toast.error(copy.syncFailed);
      } else {
        toast.error(copy.saveFailed);
      }
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex flex-col bg-background">
        <Navbar />
        <main
          className="flex flex-1 flex-col items-center justify-center px-4 py-12"
          aria-busy
          aria-label={copy.loadingProgram}
        >
          <div className="max-w-sm text-center">
            <div
              className="mx-auto mb-5 h-12 w-12 animate-spin rounded-full border-2 border-muted border-t-primary"
              role="status"
            />
            <h2 className="text-lg font-semibold text-foreground">{copy.loadingProgram}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{copy.loadingProgramHint}</p>
          </div>
        </main>
      </div>
    );
  }

  if (error || !program) {
    return (
      <div className="min-h-screen flex flex-col bg-background">
        <Navbar />
        <main className="flex flex-1 flex-col items-center justify-center px-4 py-12">
          <div role="alert" className="max-w-md text-center">
            {error === "failed" ? (
              <>
                <h2 className="text-lg font-semibold text-foreground">{copy.loadFailedTitle}</h2>
                <p className="mt-2 text-sm text-muted-foreground">{copy.loadFailedHint}</p>
              </>
            ) : (
              <>
                <h2 className="text-lg font-semibold text-foreground">{copy.notFoundTitle}</h2>
                <p className="mt-2 text-sm text-muted-foreground">{copy.notFoundHint}</p>
              </>
            )}
            <div className="mt-6 flex items-center justify-center gap-3">
              {error === "failed" && <Button onClick={retryLoad}>{copy.tryAgain}</Button>}
              <Link href="/programs" className={buttonVariants({ variant: "outline" })}>
                {copy.backToPrograms}
              </Link>
            </div>
          </div>
        </main>
      </div>
    );
  }

  return (
    <>
      <ProgramBuilder
        key={programId}
        initialProgram={program}
        saving={saving}
        backHref="/programs"
        onSave={handleSave}
        defaultExpandAllPhases
      />
      <ConfirmModal
        isOpen={pendingSave !== null}
        onClose={() => setPendingSave(null)}
        onConfirm={async () => {
          if (pendingSave) await writeProgram(program, pendingSave.data);
        }}
        title={copy.loggedDaysTitle}
        message={
          pendingSave && (
            <>
              <p>
                {copy.loggedDaysMessage(
                  pendingSave.clients.length,
                  pendingSave.clients.reduce((sum, c) => sum + c.workouts, 0)
                )}
              </p>
              <ul className="my-3 space-y-1 text-card-foreground">
                {pendingSave.clients.slice(0, NAMED_CLIENTS).map((c) => (
                  <li key={c.id} className="flex justify-between gap-4">
                    <span className="truncate">{t.placeholders[c.name] ?? c.name}</span>
                    <span className="shrink-0 tabular-nums text-muted-foreground">{copy.loggedWorkouts(c.workouts)}</span>
                  </li>
                ))}
                {pendingSave.clients.length > NAMED_CLIENTS && (
                  <li className="text-muted-foreground">{copy.moreClients(pendingSave.clients.length - NAMED_CLIENTS)}</li>
                )}
              </ul>
              <p>{copy.loggedDaysEffect}</p>
            </>
          )
        }
        confirmLabel={copy.saveAnyway}
        confirmLoadingLabel={copy.savingAnyway}
      />
    </>
  );
}
