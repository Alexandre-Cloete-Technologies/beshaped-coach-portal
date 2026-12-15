"use client";

import { useEffect, useMemo, useState } from "react";
import { arrayRemove, arrayUnion, collection, doc, getDoc, getDocs, updateDoc, type DocumentReference } from "firebase/firestore";
import { BookOpen, Loader2, Plus, Trash2 } from "lucide-react";
import { db } from "@/lib/firebase";
import { assignProgramToClient } from "@/lib/programAssignment";
import { useToast } from "@/lib/toast";
import { useMessages } from "@/lib/i18n/LocaleProvider";
import { Button } from "@/components/ui/button";
import Panel, { Badge, EmptyState } from "./components/Panel";
import type { ClientWorkoutLog, LoadState } from "./lib/clientLogs";
import type { ClientProfile } from "./page";

interface ProgramItem {
  id: string;
  name: string;
  accessType: "free" | "paid" | "assigned";
  weeks: number;
}

type Logs = LoadState<ClientWorkoutLog[]> & { reload: () => void };

function programFrom(id: string, data: Record<string, unknown> | undefined): ProgramItem {
  const phases = Array.isArray(data?.phases) ? data.phases.length : 0;
  const access = data?.accessType;
  return {
    id,
    name: (typeof data?.name === "string" && data.name) || "Untitled Program",
    accessType: access === "paid" || access === "assigned" ? access : "free",
    weeks: Number(data?.totalDuration) || phases * 4 || 0,
  };
}

/**
 * The programs the client can open in the app (`users.availablePrograms`) and which one they follow
 * (`users.currentProgram`). Adding or making a program current goes through `assignProgramToClient`, the same as the
 * Assign program dialog, so the client gets the program's userPrograms doc and a scheduled workoutLog per day.
 */
export default function ClientPrograms({
  client,
  workoutLogs,
  onCurrentProgramChange,
  onProgramsChange,
}: {
  client: ClientProfile;
  workoutLogs: Logs;
  onCurrentProgramChange: (id: string, name: string) => void;
  /** The client's program list changed (which program the app shows them may have too). */
  onProgramsChange: () => void;
}) {
  const t = useMessages();
  const copy = t.clientDetail;
  const toast = useToast();
  const [state, setState] = useState<LoadState<{ assigned: ProgramItem[]; all: ProgramItem[] }>>({ status: "loading" });
  const [reloadKey, setReloadKey] = useState(0);
  const [selectedId, setSelectedId] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const userSnap = await getDoc(doc(db, "users", client.id));
      const refs = ((userSnap.data()?.availablePrograms ?? []) as unknown[]).filter(
        (r): r is DocumentReference => !!r && typeof r === "object" && "path" in r
      );
      const [assignedSnaps, allSnap] = await Promise.all([
        Promise.all(refs.map((ref) => getDoc(ref).catch(() => null))),
        getDocs(collection(db, "programs")),
      ]);
      const assigned = assignedSnaps
        .filter((s): s is NonNullable<typeof s> => !!s && s.exists())
        .map((s) => programFrom(s.id, s.data()));
      const all = allSnap.docs.map((d) => programFrom(d.id, d.data())).sort((a, b) => a.name.localeCompare(b.name));
      if (!cancelled) setState({ status: "ready", data: { assigned, all } });
    })().catch((error) => {
      console.error("Error loading client programs:", error);
      if (!cancelled) setState({ status: "error" });
    });
    return () => {
      cancelled = true;
    };
  }, [client.id, reloadKey]);

  const progress = useMemo(() => {
    const map = new Map<string, { done: number; total: number }>();
    if (workoutLogs.status !== "ready") return map;
    for (const log of workoutLogs.data) {
      if (!log.programId) continue;
      const p = map.get(log.programId) ?? { done: 0, total: 0 };
      p.total += 1;
      if (log.status === "completed") p.done += 1;
      map.set(log.programId, p);
    }
    return map;
  }, [workoutLogs]);

  const assigned = state.status === "ready" ? state.data.assigned : [];
  const toAdd = state.status === "ready" ? state.data.all.filter((p) => !assigned.some((a) => a.id === p.id)) : [];
  // Current first, then by name.
  const sorted = [...assigned].sort(
    (a, b) => Number(b.id === client.currentProgramId) - Number(a.id === client.currentProgramId) || a.name.localeCompare(b.name)
  );

  const accessLabel = (p: ProgramItem) =>
    p.accessType === "paid" ? t.programs.paid : p.accessType === "assigned" ? t.programs.custom : t.programs.free;

  const add = async () => {
    const program = toAdd.find((p) => p.id === selectedId);
    if (!program) return;
    setBusyId(program.id);
    try {
      const ref = doc(db, "programs", program.id);
      // A client with no current program starts following the first one they get.
      const makeCurrent = !client.currentProgramId;
      await updateDoc(doc(db, "users", client.id), {
        availablePrograms: arrayUnion(ref),
        ...(makeCurrent ? { currentProgram: ref } : {}),
      });
      await assignProgramToClient(client.id, program.id, program.name);
      setSelectedId("");
      setState((s) => (s.status === "ready" ? { status: "ready", data: { ...s.data, assigned: [...s.data.assigned, program] } } : s));
      if (makeCurrent) onCurrentProgramChange(program.id, program.name);
      else {
        workoutLogs.reload();
        onProgramsChange();
      }
      toast.success(copy.programAdded(program.name));
    } catch (error) {
      console.error("Error adding program:", error);
      toast.error(copy.programAddFailed);
    } finally {
      setBusyId(null);
    }
  };

  const makeCurrent = async (program: ProgramItem) => {
    setBusyId(program.id);
    try {
      await updateDoc(doc(db, "users", client.id), { currentProgram: doc(db, "programs", program.id) });
      await assignProgramToClient(client.id, program.id, program.name);
      onCurrentProgramChange(program.id, program.name);
      toast.success(copy.programNowCurrent(program.name));
    } catch (error) {
      console.error("Error changing the current program:", error);
      toast.error(copy.programChangeFailed);
    } finally {
      setBusyId(null);
    }
  };

  const remove = async (program: ProgramItem) => {
    setBusyId(program.id);
    try {
      // The client's logs for it stay: their history isn't deleted, the program just leaves their list.
      await updateDoc(doc(db, "users", client.id), { availablePrograms: arrayRemove(doc(db, "programs", program.id)) });
      setState((s) =>
        s.status === "ready" ? { status: "ready", data: { ...s.data, assigned: s.data.assigned.filter((p) => p.id !== program.id) } } : s
      );
      setConfirmRemoveId(null);
      onProgramsChange();
      toast.success(copy.programRemoved(program.name));
    } catch (error) {
      console.error("Error removing program:", error);
      toast.error(copy.programRemoveFailed);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <Panel
      title={copy.programsTitle}
      description={copy.programsHint}
      action={
        state.status === "ready" &&
        toAdd.length > 0 && (
          <>
            <select
              value={selectedId}
              onChange={(e) => setSelectedId(e.target.value)}
              aria-label={copy.chooseProgram}
              className="h-9 min-w-0 flex-1 rounded-lg sm:min-w-52 sm:flex-none border border-border bg-card px-2.5 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            >
              <option value="">{copy.chooseProgram}</option>
              {toAdd.map((p) => (
                <option key={p.id} value={p.id}>
                  {t.placeholders[p.name] ?? p.name}
                </option>
              ))}
            </select>
            <Button size="sm" className="h-9" onClick={() => void add()} disabled={!selectedId || busyId !== null}>
              {busyId && busyId === selectedId ? <Loader2 className="animate-spin" /> : <Plus />}
              {copy.add}
            </Button>
          </>
        )
      }
      wideAction
      bodyClassName="px-0 pb-2 pt-3"
    >
      {state.status === "loading" && (
        <p className="flex items-center gap-2 px-5 py-6 text-sm text-muted-foreground" role="status">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
          {copy.loadingPrograms}
        </p>
      )}
      {state.status === "error" && (
        <div role="alert" className="flex items-center justify-between px-5 py-4 text-sm text-destructive">
          <span>{copy.loadFailed}</span>
          <button type="button" onClick={() => setReloadKey((k) => k + 1)} className="font-medium text-foreground hover:underline">
            {copy.retry}
          </button>
        </div>
      )}
      {state.status === "ready" && sorted.length === 0 && (
        <div className="px-5 pb-3">
          <EmptyState icon={<BookOpen className="h-5 w-5" />} title={copy.noPrograms} hint={copy.noProgramsHint} />
        </div>
      )}
      {sorted.length > 0 && (
        <ul className="divide-y divide-border border-t border-border">
          {sorted.map((program) => {
            const isCurrent = program.id === client.currentProgramId;
            const p = progress.get(program.id);
            const confirming = confirmRemoveId === program.id;
            return (
              <li key={program.id} className="px-5 py-3">
                <div className="flex items-center gap-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <p className="truncate font-medium text-foreground">{t.placeholders[program.name] ?? program.name}</p>
                      {isCurrent && <Badge tone="success">{copy.current}</Badge>}
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {[accessLabel(program), program.weeks ? t.programs.weekCount(program.weeks) : null]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  </div>
                  {p && p.total > 0 && (
                    <div className="hidden w-40 shrink-0 sm:block">
                      <div className="mb-1 flex justify-between text-xs text-muted-foreground">
                        <span>{copy.workoutsDone(p.done, p.total)}</span>
                      </div>
                      <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                        <div className="h-full rounded-full bg-beshaped-dark-green" style={{ width: `${Math.round((p.done / p.total) * 100)}%` }} />
                      </div>
                    </div>
                  )}
                  <div className="flex shrink-0 items-center justify-end sm:w-44 gap-1">
                    {!isCurrent && (
                      <Button variant="outline" size="sm" onClick={() => void makeCurrent(program)} disabled={busyId !== null}>
                        {busyId === program.id && !confirming && <Loader2 className="animate-spin" />}
                        {copy.makeCurrent}
                      </Button>
                    )}
                    <Button
                      variant="ghost"
                      size="sm"
                      className="w-8 px-0 text-muted-foreground hover:text-destructive"
                      onClick={() => setConfirmRemoveId(program.id)}
                      disabled={isCurrent || busyId !== null}
                      title={isCurrent ? copy.cantRemoveCurrent : copy.removeProgram(program.name)}
                      aria-label={copy.removeProgram(program.name)}
                    >
                      <Trash2 />
                    </Button>
                  </div>
                </div>
                {confirming && (
                  <div className="mt-3 flex flex-col gap-3 rounded-lg border border-border bg-muted/40 p-3 sm:flex-row sm:items-center sm:justify-between">
                    <p className="text-sm text-foreground">{copy.removeConfirm(program.name, client.name)}</p>
                    <div className="flex shrink-0 gap-2">
                      <Button variant="outline" size="sm" onClick={() => setConfirmRemoveId(null)} disabled={busyId !== null}>
                        {copy.cancel}
                      </Button>
                      <Button variant="destructive" size="sm" onClick={() => void remove(program)} disabled={busyId !== null}>
                        {busyId === program.id && <Loader2 className="animate-spin" />}
                        {copy.remove}
                      </Button>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}
