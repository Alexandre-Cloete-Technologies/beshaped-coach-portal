/**
 * Who may change a saved workout. Workouts store the creating coach's uid in `createdBy` (beshaped-backend#29).
 * Older ones have no creator or the literal "coach"/"admin": those stay shared, so nobody is locked out of them.
 * Firestore rules don't check this yet (any coach can write any workout), so for now it's enforced in the UI only.
 */

const LEGACY_CREATORS = new Set(["", "coach", "admin"]);

/** The creating coach's uid, or null for a shared (older) workout. */
export function workoutOwnerUid(createdBy: unknown): string | null {
  if (typeof createdBy !== "string") return null;
  const value = createdBy.trim();
  return LEGACY_CREATORS.has(value) ? null : value;
}

/** The creator and admins can edit or delete; shared workouts anyone can. */
export function canEditWorkout(ownerUid: string | null, uid: string, role: string): boolean {
  return ownerUid === null || ownerUid === uid || role === "admin";
}
