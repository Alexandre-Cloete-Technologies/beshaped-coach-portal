import { type Guideline, newId } from "./foods";

// Browser-only, like the plans themselves, until nutrition data moves to Firestore (see /schema-change).
const STORAGE_KEY = "beshaped:nutrition-defaults";

/** What the coach writes for most clients: the general guidelines and the welcome message. */
export interface PlanDefaults {
  guidelines: { title: string; text: string }[];
  message?: string;
}

export function getPlanDefaults(): PlanDefaults | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PlanDefaults;
    return Array.isArray(parsed.guidelines) ? parsed : null;
  } catch {
    return null;
  }
}

export function savePlanDefaults(guidelines: Guideline[], message: string | undefined) {
  const defaults: PlanDefaults = {
    guidelines: guidelines
      .filter((g) => g.title.trim() || g.text.trim())
      .map((g) => ({ title: g.title.trim(), text: g.text.trim() })),
    message: message?.trim() || undefined,
  };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(defaults));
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
