import { CIRCUMFERENCE_KEYS, PHOTO_POSES, SKINFOLD_SITES, type CircumferenceKey, type PhotoPose, type Sex } from "./fields";

/**
 * Assessment drafts, kept in this browser until the coach saves them (`store.ts`). One draft per client, so
 * switching clients never carries one client's numbers over to another. Stored per coach (by uid), so a shared
 * browser doesn't show one coach's client measurements to another.
 */

const KEY_PREFIX = "beshaped-coach-assessment-draft";
const storageKey = (uid: string) => `${KEY_PREFIX}:${uid}`;

/** The draft of the form before a client is chosen. */
export const NO_CLIENT = "";

export interface ClientDraft {
  /** The assessment's document id, made with the draft so that saving twice can't make two records. */
  id: string;
  /** Set when a saved assessment is being corrected: its saved date, and its `updatedAt` when it was opened. */
  editing: { date: string; seconds: number; nanoseconds: number } | null;
  /** Storage paths of the photos the corrected assessment already has. */
  savedPhotos: Partial<Record<PhotoPose, string>>;
  assessmentDate: string;
  sex: Sex | "";
  height: string;
  weight: string;
  age: string;
  circumferences: Record<CircumferenceKey, string>;
  skinfolds: Record<string, string>;
  observations: string;
}

export interface DraftStore {
  v: 2;
  /** The client the page last showed. */
  selectedClientId: string;
  /** By client id; NO_CLIENT for the form before a client is chosen. */
  drafts: Record<string, ClientDraft>;
}

const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, "0")).join("");

export function emptyDraft(today: string): ClientDraft {
  return {
    id: newId(),
    editing: null,
    savedPhotos: {},
    assessmentDate: today,
    sex: "",
    height: "",
    weight: "",
    age: "",
    circumferences: Object.fromEntries(CIRCUMFERENCE_KEYS.map((k) => [k, ""])) as Record<CircumferenceKey, string>,
    skinfolds: Object.fromEntries(SKINFOLD_SITES.map((s) => [s, ""])),
    observations: "",
  };
}

/** Nothing typed yet (the date doesn't count: it's filled in on its own). A correction is never empty. */
export function isEmptyDraft(d: ClientDraft): boolean {
  return (
    !d.editing &&
    !d.observations.trim() &&
    !d.sex &&
    !d.height.trim() &&
    !d.weight.trim() &&
    !d.age.trim() &&
    Object.values(d.circumferences).every((v) => !v.trim()) &&
    Object.values(d.skinfolds).every((v) => !v.trim())
  );
}

const text = (v: unknown) => (typeof v === "string" ? v : "");

/** A draft from stored JSON, with every field present and of the right type. */
function readClientDraft(raw: Record<string, unknown>, today: string, circumferenceSource?: Record<string, unknown>): ClientDraft {
  const d = emptyDraft(today);
  d.id = text(raw.id) || d.id;
  const editing = raw.editing as ClientDraft["editing"] | undefined;
  if (editing && typeof editing.seconds === "number" && typeof editing.nanoseconds === "number") {
    d.editing = { date: text(editing.date), seconds: editing.seconds, nanoseconds: editing.nanoseconds };
    const saved = (raw.savedPhotos as Record<string, unknown> | undefined) ?? {};
    for (const { key } of PHOTO_POSES) if (text(saved[key])) d.savedPhotos[key] = text(saved[key]);
  }
  d.observations = text(raw.observations);
  d.assessmentDate = text(raw.assessmentDate) || today;
  d.sex = raw.sex === "female" || raw.sex === "male" ? raw.sex : "";
  d.height = text(raw.height);
  d.weight = text(raw.weight);
  d.age = text(raw.age);
  const circ = (circumferenceSource ?? (raw.circumferences as Record<string, unknown> | undefined)) ?? {};
  for (const k of CIRCUMFERENCE_KEYS) d.circumferences[k] = text(circ[k]);
  const folds = (raw.skinfolds as Record<string, unknown> | undefined) ?? {};
  for (const s of SKINFOLD_SITES) d.skinfolds[s] = text(folds[s]);
  return d;
}

/**
 * The coach's drafts. A draft saved before drafts were per client (one flat draft) is filed under the client it
 * was for, so nothing typed is lost.
 */
export function readDraftStore(uid: string, today: string): DraftStore {
  const empty: DraftStore = { v: 2, selectedClientId: NO_CLIENT, drafts: {} };
  try {
    const parsed = JSON.parse(localStorage.getItem(storageKey(uid)) ?? "null") as Record<string, unknown> | null;
    if (!parsed || typeof parsed !== "object") return empty;
    if (parsed.v === 2 && parsed.drafts && typeof parsed.drafts === "object") {
      const drafts: Record<string, ClientDraft> = {};
      for (const [id, raw] of Object.entries(parsed.drafts as Record<string, unknown>)) {
        if (raw && typeof raw === "object") drafts[id] = readClientDraft(raw as Record<string, unknown>, today);
      }
      return { v: 2, selectedClientId: text(parsed.selectedClientId), drafts };
    }
    // Version 1: the fields at the top level, circumferences flattened in.
    const clientId = text(parsed.selectedClientId);
    const draft = readClientDraft(parsed, today, parsed);
    return { v: 2, selectedClientId: clientId, drafts: isEmptyDraft(draft) ? {} : { [clientId]: draft } };
  } catch {
    return empty;
  }
}

/** Saves the drafts, leaving out empty ones so the list of clients with drafts stays meaningful. */
export function writeDraftStore(uid: string, store: DraftStore) {
  const drafts = Object.fromEntries(Object.entries(store.drafts).filter(([, d]) => !isEmptyDraft(d)));
  try {
    localStorage.setItem(storageKey(uid), JSON.stringify({ ...store, drafts }));
  } catch (err) {
    console.error("Failed to save the assessment draft:", err);
  }
}
