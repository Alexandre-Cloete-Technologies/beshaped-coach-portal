import {
  doc,
  DocumentReference,
  getDocFromServer,
  runTransaction,
  where,
  type DocumentData,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import {
  chunk,
  type CoachScope,
  fetchScopedClients,
  fetchUserProgramsForClients,
  getDocsWhereIn,
} from "@/lib/coachScope";
import {
  buildProgramWorkoutSlots,
  newProgramWorkoutLog,
  type ProgramWorkoutSlot,
  slotWorkoutLogId,
  TRANSACTION_CHUNK,
  type WorkoutLogExercise,
} from "@/lib/workoutLogSeed";
import type { ProgramFormData } from "./useProgramEditor";

const slotsByKey = (program: ProgramFormData): Map<string, ProgramWorkoutSlot> =>
  new Map(buildProgramWorkoutSlots(program).map((slot) => [slot.key, slot]));

/** Workout days that were in the program before the save and aren't any more (deleted, shortened, cleared or moved). */
const removedSlots = (previous: ProgramFormData, updated: ProgramFormData): ProgramWorkoutSlot[] => {
  const kept = slotsByKey(updated);
  return Array.from(slotsByKey(previous).values()).filter((slot) => !kept.has(slot.key));
};

/** Started, completed or skipped: a log the sync keeps when its day leaves the program. */
const isLogged = (log: DocumentData): boolean => log.status !== "to-be-completed" || Boolean(log.timeStartedAt);

export interface AffectedClient {
  id: string;
  name: string;
  /** Workouts on removed days that they already started, finished or skipped. */
  workouts: number;
}

/**
 * The signed-in coach's clients (all for an admin, archived ones too, like the sync) who already logged workouts on
 * days this save would remove; most workouts first. Those logs stay in the client's history but no longer belong to
 * a program day. Reads only, and only when days are removed. Throws when offline, so a save can't skip the check.
 */
export const findLoggedClientsOnRemovedDays = async (
  previousProgram: ProgramFormData,
  updatedProgram: ProgramFormData,
  programRef: DocumentReference,
  scope: CoachScope
): Promise<AffectedClient[]> => {
  const removed = removedSlots(previousProgram, updatedProgram);
  if (removed.length === 0) return [];

  await getDocFromServer(programRef);
  const clientDocs = await fetchScopedClients(scope, { includeArchived: true });
  const logDocs = await getDocsWhereIn("workoutLogs", "userId", clientDocs.map((d) => d.id), [
    where("programId", "==", programRef.id),
  ]);
  const logged = new Set(logDocs.filter((d) => isLogged(d.data())).map((d) => d.id));

  return clientDocs
    .map((d) => ({
      id: d.id,
      name: d.data().displayName || d.data().username || "Unknown User",
      workouts: removed.filter((slot) => logged.has(slotWorkoutLogId(d.id, programRef.id, slot))).length,
    }))
    .filter((c) => c.workouts > 0)
    .sort((a, b) => b.workouts - a.workouts || a.name.localeCompare(b.name));
};

// phaseNumber is included: deleting an earlier phase moves a day's position but not its phaseId (or doc id).
const slotContent = (slot: ProgramWorkoutSlot): string =>
  JSON.stringify({ phaseNumber: slot.phaseNumber, workoutName: slot.workoutName, exercises: slot.exercises });

const hasDoneSet = (exercise: DocumentData | undefined): boolean =>
  Array.isArray(exercise?.sets) && exercise.sets.some((s: DocumentData) => s?.completed === true);

/**
 * The program's exercises for a started log, keeping what the client already logged: an exercise that is still in
 * the program keeps its sets if any is done, and a removed exercise stays only if it has a done set.
 */
const mergeLoggedSets = (current: DocumentData[], template: WorkoutLogExercise[]): DocumentData[] => {
  const currentById = new Map(current.map((ex) => [ex?.exerciseId, ex]));
  const templateIds = new Set(template.map((ex) => ex.exerciseId));
  const merged: DocumentData[] = template.map((ex) => {
    const logged = currentById.get(ex.exerciseId);
    return hasDoneSet(logged) ? { ...ex, sets: logged!.sets } : ex;
  });
  return [...merged, ...current.filter((ex) => !templateIds.has(ex?.exerciseId) && hasDoneSet(ex))];
};

interface SlotChange {
  /** The day as saved, or as it was before the save if it was removed (its numbers give the doc id). */
  slot: ProgramWorkoutSlot;
  /** False when the save removed the day. */
  inProgram: boolean;
  /** Its name or exercises differ from before the save. */
  contentChanged: boolean;
}

type LogWrite =
  | { op: "set"; data: DocumentData }
  | { op: "update"; data: DocumentData }
  | { op: "delete" };

/**
 * What a program save does to one client's log for one day (workoutLogs data contract, 2026-10-19):
 * create a missing day; refresh a scheduled day; update a started day but keep its logged sets; never touch a
 * completed or skipped log; on a removed day, delete only a scheduled log.
 */
const planLogWrite = (
  current: DocumentData | undefined,
  change: SlotChange,
  userId: string,
  programId: string,
  programName: string,
  nameChanged: boolean
): LogWrite | null => {
  const { slot, inProgram, contentChanged } = change;

  if (!inProgram) return current?.status === "to-be-completed" ? { op: "delete" } : null;
  if (!current) return { op: "set", data: newProgramWorkoutLog(userId, programId, programName, slot) };

  if (current.status === "to-be-completed") {
    if (!contentChanged && !nameChanged) return null;
    return {
      op: "update",
      data: { programName, phaseNumber: slot.phaseNumber, workoutName: slot.workoutName, exercises: slot.exercises },
    };
  }
  if (current.status === "in-progress") {
    if (contentChanged) {
      const exercises = mergeLoggedSets(Array.isArray(current.exercises) ? current.exercises : [], slot.exercises);
      return { op: "update", data: { programName, phaseNumber: slot.phaseNumber, workoutName: slot.workoutName, exercises } };
    }
    return nameChanged ? { op: "update", data: { programName } } : null;
  }
  return null;
};

/**
 * Brings the open workoutLogs of clients on this program in line with the saved program. Only the signed-in coach's
 * clients (all clients for an admin) are read and synced; other coaches' clients on the same program keep their
 * current logs until their coach (or an admin) saves the program.
 */
export const syncWorkoutLogsForProgramChange = async (
  previousProgram: ProgramFormData,
  updatedProgram: ProgramFormData,
  programRef: DocumentReference,
  scope: CoachScope
): Promise<void> => {
  const programId = programRef.id;
  const programName = updatedProgram.name || previousProgram.name || "Unknown Program";
  const nameChanged = (updatedProgram.name || "") !== (previousProgram.name || "");
  const previousSlots = slotsByKey(previousProgram);
  const updatedSlots = slotsByKey(updatedProgram);

  const changes: SlotChange[] = [
    ...Array.from(updatedSlots.values()).map((slot) => {
      const before = previousSlots.get(slot.key);
      return { slot, inProgram: true, contentChanged: !before || slotContent(before) !== slotContent(slot) };
    }),
    ...removedSlots(previousProgram, updatedProgram).map((slot) => ({ slot, inProgram: false, contentChanged: true })),
  ];

  try {
    // Archived clients too: their logs should match the program if they're restored.
    const clientDocs = await fetchScopedClients(scope, { includeArchived: true });
    const clientIds = clientDocs.map((d) => d.id);
    if (clientIds.length === 0) return;

    const [userProgramDocs, workoutLogDocs] = await Promise.all([
      fetchUserProgramsForClients(clientIds, [where("programId", "==", programId)]),
      getDocsWhereIn("workoutLogs", "userId", clientIds, [where("programId", "==", programId)]),
    ]);

    // Assigned: the program is their current one (users.currentProgram stays a reference), or they have a
    // userPrograms doc for it.
    const assignedUserIds = new Set<string>();
    clientDocs.forEach((clientDoc) => {
      if (clientDoc.data().currentProgram?.path === programRef.path) assignedUserIds.add(clientDoc.id);
    });
    userProgramDocs.forEach((userProgramDoc) => {
      const userId = userProgramDoc.data().userId;
      if (typeof userId === "string" && userId) assignedUserIds.add(userId);
    });

    const existingLogs = new Map(workoutLogDocs.map((d) => [d.id, d.data()]));

    for (const userId of assignedUserIds) {
      // Plan from the query, then re-read each doc in a transaction so a log the app wrote meanwhile wins.
      const targets = changes
        .map((change) => ({ change, id: slotWorkoutLogId(userId, programId, change.slot) }))
        .filter(({ change, id }) =>
          planLogWrite(existingLogs.get(id), change, userId, programId, programName, nameChanged) !== null
        );

      for (const part of chunk(targets, TRANSACTION_CHUNK)) {
        await runTransaction(db, async (transaction) => {
          const refs = part.map(({ id }) => doc(db, "workoutLogs", id));
          const snapshots = await Promise.all(refs.map((ref) => transaction.get(ref)));
          snapshots.forEach((snapshot, i) => {
            const current = snapshot.exists() ? snapshot.data() : undefined;
            const write = planLogWrite(current, part[i].change, userId, programId, programName, nameChanged);
            if (!write) return;
            if (write.op === "set") transaction.set(refs[i], write.data);
            else if (write.op === "update") transaction.update(refs[i], write.data);
            else transaction.delete(refs[i]);
          });
        });
      }
    }
  } catch (syncError) {
    console.error("Error syncing workoutLogs for program change:", syncError);
    // Surface it: the program itself is saved, but clients' upcoming workouts may still show the old version.
    throw new WorkoutLogSyncError();
  }
};

/** The program was saved, but updating clients' upcoming workouts failed (safe to retry by saving again). */
export class WorkoutLogSyncError extends Error {
  constructor() {
    super(
      "The program was saved, but some clients' upcoming workouts couldn't be updated. Click Save Changes again to retry."
    );
    this.name = "WorkoutLogSyncError";
  }
}
