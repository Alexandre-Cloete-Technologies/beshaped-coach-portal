import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDocs,
  query,
  runTransaction,
  serverTimestamp,
  where,
} from "firebase/firestore";
import { deleteObject, ref, uploadBytes } from "firebase/storage";
import { db, storage } from "@/lib/firebase";
import { requireServerResult } from "@/lib/firebase/serverResult";
import type { PortalRole } from "@/lib/auth/AuthProvider";
import { computeBmi, jacksonPollock7BodyFat } from "./bodyComposition";
import { localDateString } from "./dates";
import { emptyDraft, type ClientDraft } from "./drafts";
import { CIRCUMFERENCE_KEYS, PHOTO_POSES, SKINFOLD_SITES, type CircumferenceKey, type PhotoPose, type Sex } from "./fields";

/**
 * Saved assessments: one `assessments` doc per client per measuring day. What wasn't measured is left out, never 0
 * or null. The rules in beshaped-backend/firestore.rules check the same fields and ranges, so change both together.
 */

export type SavedPhotos = Partial<Record<PhotoPose, string>>;

export interface AssessmentRecord {
  id: string;
  userId: string;
  /** The day it was measured, YYYY-MM-DD (not when it was typed in; that's createdAt). */
  date: string;
  sex?: Sex;
  age?: number;
  heightCm?: number;
  weightKg?: number;
  circumferencesCm?: Partial<Record<CircumferenceKey, number>>;
  /** Keys are SKINFOLD_SITES in lower case. */
  skinfoldsMm?: Record<string, number>;
  results?: { bmi?: number; bodyFatPercent?: number; bodyFatMethod?: string };
  /** Storage paths, not URLs. */
  photos?: SavedPhotos;
  observations?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type Range = readonly [min: number, max: number];

export const LIMITS = {
  age: [5, 120],
  height: [50, 260],
  weight: [20, 400],
  circumference: [5, 300],
  skinfold: [1, 120],
} as const satisfies Record<string, Range>;

export const MAX_OBSERVATIONS = 5000;

/** The form's values that can't be saved, by field, with the range they should be in. `date` has none. */
export type Problems = Record<string, Range | null>;

export const circumferenceField = (key: CircumferenceKey) => `circumference.${key}`;
export const skinfoldField = (site: string) => `skinfold.${site}`;

/** Changed or deleted by someone else since it was opened. */
export class AssessmentConflict extends Error {}

type Measurements = Omit<AssessmentRecord, "id" | "userId" | "photos" | "createdAt" | "updatedAt">;

/** Form text to stored numbers (one decimal). Empty means not measured; unreadable or out of range is a problem. */
export function toMeasurements(d: ClientDraft): { record: Measurements; problems: Problems } {
  const problems: Problems = {};
  const read = (field: string, raw: string, range: Range): number | undefined => {
    const typed = raw.trim();
    if (!typed) return undefined;
    const n = /^(\d+\.?\d*|\.\d+)$/.test(typed) ? Math.round(Number(typed) * 10) / 10 : NaN;
    if (n >= range[0] && n <= range[1]) return n;
    problems[field] = range;
    return undefined;
  };

  if (!/^20\d{2}-\d{2}-\d{2}$/.test(d.assessmentDate) || d.assessmentDate > localDateString(new Date())) problems.date = null;
  const record: Measurements = { date: d.assessmentDate };
  if (d.sex) record.sex = d.sex;
  const age = read("age", d.age, LIMITS.age);
  const height = read("height", d.height, LIMITS.height);
  const weight = read("weight", d.weight, LIMITS.weight);
  if (age !== undefined) record.age = age;
  if (height !== undefined) record.heightCm = height;
  if (weight !== undefined) record.weightKg = weight;

  const circumferences: Partial<Record<CircumferenceKey, number>> = {};
  for (const key of CIRCUMFERENCE_KEYS) {
    const n = read(circumferenceField(key), d.circumferences[key], LIMITS.circumference);
    if (n !== undefined) circumferences[key] = n;
  }
  if (Object.keys(circumferences).length) record.circumferencesCm = circumferences;

  const skinfolds: Record<string, number> = {};
  for (const site of SKINFOLD_SITES) {
    const n = read(skinfoldField(site), d.skinfolds[site], LIMITS.skinfold);
    if (n !== undefined) skinfolds[site.toLowerCase()] = n;
  }
  if (Object.keys(skinfolds).length) record.skinfoldsMm = skinfolds;

  // Worked out from the rounded numbers that are stored, so results can always be reproduced from the record.
  const results: NonNullable<AssessmentRecord["results"]> = {};
  const bmi = computeBmi(String(height ?? ""), String(weight ?? ""));
  if (bmi) results.bmi = Math.round(bmi.value * 10) / 10;
  const bodyFat = jacksonPollock7BodyFat(
    d.sex,
    String(age ?? ""),
    SKINFOLD_SITES.map((s) => String(skinfolds[s.toLowerCase()] ?? ""))
  );
  if (bodyFat !== null) {
    results.bodyFatPercent = Math.round(bodyFat * 10) / 10;
    results.bodyFatMethod = "jackson-pollock-7-siri";
  }
  if (Object.keys(results).length) record.results = results;

  const observations = d.observations.trim();
  if (observations) record.observations = observations;
  return { record, problems };
}

/** A saved record back in the form, to correct it. */
export function toDraft(r: AssessmentRecord): ClientDraft {
  const typed = (n: number | undefined) => (n === undefined ? "" : String(n));
  const d = emptyDraft(r.date);
  d.id = r.id;
  d.editing = r.updatedAt ? { date: r.date, seconds: r.updatedAt.seconds, nanoseconds: r.updatedAt.nanoseconds } : null;
  d.savedPhotos = { ...r.photos };
  d.sex = r.sex ?? "";
  d.age = typed(r.age);
  d.height = typed(r.heightCm);
  d.weight = typed(r.weightKg);
  for (const key of CIRCUMFERENCE_KEYS) d.circumferences[key] = typed(r.circumferencesCm?.[key]);
  for (const site of SKINFOLD_SITES) d.skinfolds[site] = typed(r.skinfoldsMm?.[site.toLowerCase()]);
  d.observations = r.observations ?? "";
  return d;
}

/** One id per chosen file, so trying again uploads to the same place instead of leaving a second copy. */
const photoIds = new WeakMap<File, string>();
function photoId(file: File): string {
  const id = photoIds.get(file) ?? doc(collection(db, "assessments")).id;
  photoIds.set(file, id);
  return id;
}

const removeFiles = (paths: string[]) =>
  Promise.all(paths.map((p) => deleteObject(ref(storage, p)).catch((err) => console.error("Couldn't remove photo:", err))));

/**
 * Saves a new assessment, or a correction when the draft has `editing`. The id comes from the draft, so a retry or
 * double click lands on the same record. Photos upload first and the record is written last, so it never names a
 * photo that isn't there. Check `toMeasurements(draft).problems` before calling.
 */
export async function saveAssessment({
  userId,
  draft,
  photos: files,
  author,
}: {
  userId: string;
  draft: ClientDraft;
  photos: Record<PhotoPose, File | null>;
  author: { uid: string; role: PortalRole };
}): Promise<void> {
  const { record } = toMeasurements(draft);
  const photos: SavedPhotos = { ...draft.savedPhotos };
  await Promise.all(
    PHOTO_POSES.map(async ({ key }) => {
      const file = files[key];
      if (!file) return;
      const path = `progressPhotos/${userId}/assessments/${draft.id}/${key}-${photoId(file)}`;
      await uploadBytes(ref(storage, path), file, { contentType: file.type });
      photos[key] = path;
    })
  );

  const target = doc(db, "assessments", draft.id);
  const base = draft.editing ? new Timestamp(draft.editing.seconds, draft.editing.nanoseconds) : null;
  const replaced = await runTransaction(db, async (tx) => {
    const old = (await tx.get(target)).data();
    if (!old && base) throw new AssessmentConflict("deleted");
    if (old) {
      const mine = old.createdBy === author.uid && old.updatedBy === author.uid;
      if (base ? !base.isEqual(old.updatedAt) : !mine) throw new AssessmentConflict("changed");
    }
    tx.set(target, {
      ...record,
      ...(Object.keys(photos).length ? { photos } : {}),
      userId,
      createdBy: old?.createdBy ?? author.uid,
      createdByRole: old?.createdByRole ?? author.role,
      createdAt: old?.createdAt ?? serverTimestamp(),
      updatedBy: author.uid,
      updatedAt: serverTimestamp(),
    });
    const kept = Object.values(photos);
    return Object.values((old?.photos ?? {}) as SavedPhotos).filter((p) => !kept.includes(p));
  });
  await removeFiles(replaced);
}

/** The record first, then its photos: a failure in between leaves an unseen file, not a record with missing photos. */
export async function deleteAssessment(record: AssessmentRecord): Promise<void> {
  await deleteDoc(doc(db, "assessments", record.id));
  await removeFiles(Object.values(record.photos ?? {}));
}

/** A client's assessments, newest measuring day first. Sorted here, so it needs no index. */
export async function listAssessments(userId: string): Promise<AssessmentRecord[]> {
  const snapshot = await getDocs(query(collection(db, "assessments"), where("userId", "==", userId)));
  return requireServerResult(snapshot).docs
    .map((d) => ({ ...d.data(), id: d.id }) as AssessmentRecord)
    .filter((r) => typeof r.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(r.date))
    .sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0));
}

/** Fat and lean mass (kg), worked out when shown: weight and body fat are already in the record. */
export function massSplit(r: AssessmentRecord): { fatKg: number; leanKg: number } | null {
  const percent = r.results?.bodyFatPercent;
  if (r.weightKg === undefined || percent === undefined) return null;
  const fatKg = (r.weightKg * percent) / 100;
  return { fatKg, leanKg: r.weightKg - fatKg };
}
