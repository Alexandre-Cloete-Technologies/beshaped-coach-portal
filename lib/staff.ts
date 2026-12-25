"use client";

import { useEffect, useState } from "react";
import { collection, doc, getDocs, query, runTransaction, where } from "firebase/firestore";
import { db } from "@/lib/firebase/config";
import { requireServerResult } from "@/lib/firebase/serverResult";
import { useSignedInCoach } from "@/lib/auth/AuthProvider";
import { useMessages } from "@/lib/i18n/LocaleProvider";

/** A coach or admin a client can be assigned to. */
export interface StaffMember {
  id: string;
  name: string;
  email: string;
  isAdmin: boolean;
}

async function fetchStaff(): Promise<StaffMember[]> {
  const snapshot = requireServerResult(
    await getDocs(query(collection(db, "users"), where("role", "in", ["coach", "admin"])))
  );
  return snapshot.docs
    .map((d) => {
      const data = d.data();
      return {
        id: d.id,
        name: data.displayName || data.username || data.email || "Unnamed coach",
        email: data.email || "",
        isAdmin: data.role === "admin",
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Every coach and admin, for admins only (a coach only ever works with their own clients). Null until loaded. */
export function useStaff(): StaffMember[] | null {
  const { role } = useSignedInCoach();
  const [staff, setStaff] = useState<StaffMember[] | null>(null);

  useEffect(() => {
    if (role !== "admin") return;
    let cancelled = false;
    fetchStaff()
      .then((loaded) => !cancelled && setStaff(loaded))
      .catch((error) => console.error("Error fetching coaches:", error));
    return () => {
      cancelled = true;
    };
  }, [role]);

  return staff;
}

/** A coach's label in a picker. Role and email too: staff names in `users` aren't reliable (e.g. a coach named "Admin"). */
export function useStaffLabel(): (member: StaffMember) => string {
  const { uid } = useSignedInCoach();
  const t = useMessages();
  return (member) => {
    const details = [member.isAdmin ? t.admin : t.coach, member.id === uid ? t.addClient.you : null].filter(Boolean).join(", ");
    const email = member.email && member.email !== member.name ? ` · ${member.email}` : "";
    return `${t.placeholders[member.name] ?? member.name} (${details})${email}`;
  };
}

/** The coach uid in a `users` doc, or null. Old data can hold a name or a reference, which no coach's client list matches. */
export function coachIdOf(value: unknown): string | null {
  return typeof value === "string" && value ? value : null;
}

/**
 * Gives a client to a coach (or to nobody). Everything a coach sees and may write follows from this one field, so the
 * client moves with all their history. A transaction with one attempt, so without a connection it fails straight away
 * (more attempts keep the admin waiting on "Saving…" for half a minute).
 */
export async function setClientCoach(clientId: string, coachId: string | null): Promise<void> {
  await runTransaction(db, async (tx) => {
    const clientRef = doc(db, "users", clientId);
    const client = await tx.get(clientRef);
    if (!client.exists()) throw new Error("client-not-found");
    if (coachId) {
      const coach = await tx.get(doc(db, "users", coachId));
      if (!["coach", "admin"].includes(coach.data()?.role)) throw new Error("not-a-coach");
    }
    tx.update(clientRef, { assignedCoachId: coachId });
  }, { maxAttempts: 1 });
}
