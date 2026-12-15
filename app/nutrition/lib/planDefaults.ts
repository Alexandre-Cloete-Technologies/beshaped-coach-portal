import { doc, getDoc, serverTimestamp, setDoc } from "firebase/firestore";
import { db } from "@/lib/firebase/config";
import { type Guideline, newId } from "./foods";

/**
 * coachSettings/{uid}.nutritionDefaults: what the coach writes for most clients (the general guidelines and the
 * welcome message). Only that coach reads and writes their own settings doc.
 */
export interface PlanDefaults {
  guidelines: { title: string; text: string }[];
  message?: string;
}

export async function getPlanDefaults(uid: string): Promise<PlanDefaults | null> {
  const snap = await getDoc(doc(db, "coachSettings", uid));
  const value = snap.get("nutritionDefaults") as Partial<PlanDefaults> | undefined;
  if (!value || !Array.isArray(value.guidelines)) return null;
  return {
    guidelines: value.guidelines.filter((g) => g && typeof g.title === "string" && typeof g.text === "string"),
    message: typeof value.message === "string" && value.message ? value.message : undefined,
  };
}

export function defaultsFrom(guidelines: Guideline[], message: string | undefined) {
  return {
    guidelines: guidelines
      .filter((g) => g.title.trim() || g.text.trim())
      .map((g) => ({ title: g.title.trim(), text: g.text.trim() })),
    message: message?.trim() || null,
  };
}

export async function savePlanDefaults(uid: string, guidelines: Guideline[], message: string | undefined): Promise<void> {
  await setDoc(
    doc(db, "coachSettings", uid),
    { nutritionDefaults: defaultsFrom(guidelines, message), updatedAt: serverTimestamp() },
    { merge: true }
  );
}

/**
 * Adds the default sections a plan doesn't have yet (matched by title) and fills empty ones; sections the
 * coach already wrote stay as they are.
 */
export function mergeDefaultGuidelines(current: Guideline[], defaults: PlanDefaults["guidelines"]): Guideline[] {
  const next = current.map((g) => ({ ...g }));
  for (const d of defaults) {
    const match = next.find((g) => g.title.trim().toLowerCase() === d.title.toLowerCase());
    if (!match) next.push({ id: newId(), title: d.title, text: d.text });
    else if (!match.text.trim()) match.text = d.text;
  }
  return next;
}
