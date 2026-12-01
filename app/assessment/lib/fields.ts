/** The measurements on the assessment form, in the order a coach takes them. */

export const TORSO_FIELDS = [
  { key: "shoulder", label: "Shoulder" },
  { key: "chest", label: "Chest" },
  { key: "waist", label: "Waist" },
  { key: "abdominal", label: "Abdominal" },
  { key: "hip", label: "Hip" },
] as const;

/** Limbs are measured on both sides; each row is one left/right pair. */
export const LIMB_ROWS = [
  { id: "armRelaxed", label: "Arm, relaxed", left: "leftArm", right: "rightArm" },
  { id: "armFlexed", label: "Arm, flexed", left: "leftArmContracted", right: "rightArmContracted" },
  { id: "forearm", label: "Forearm", left: "leftForearm", right: "rightForearm" },
  { id: "thigh", label: "Thigh", left: "leftThigh", right: "rightThigh" },
  { id: "calf", label: "Calf", left: "leftCalf", right: "rightCalf" },
] as const;

export type CircumferenceKey =
  | (typeof TORSO_FIELDS)[number]["key"]
  | (typeof LIMB_ROWS)[number]["left"]
  | (typeof LIMB_ROWS)[number]["right"];

export const CIRCUMFERENCE_KEYS: CircumferenceKey[] = [
  ...TORSO_FIELDS.map((f) => f.key),
  ...LIMB_ROWS.flatMap((r) => [r.left, r.right]),
];

/** Jackson-Pollock 7-site skinfolds. The names are also the draft's keys, so don't rename them. */
export const SKINFOLD_SITES = [
  "Chest",
  "Midaxillary",
  "Triceps",
  "Subscapular",
  "Abdominal",
  "Suprailiac",
  "Thigh",
] as const;

export type Sex = "female" | "male";

export const PHOTO_POSES = [
  { key: "front", label: "Front" },
  { key: "side", label: "Side" },
  { key: "back", label: "Back" },
] as const;

export type PhotoPose = (typeof PHOTO_POSES)[number]["key"];

/** Counts the filled-in values, for the "3 of 5" progress on each section. */
export function countFilled(values: string[]): number {
  return values.filter((v) => v.trim() !== "").length;
}

/** Keeps a typed measurement numeric: digits and one decimal point (a comma counts as one). */
export function sanitizeDecimal(raw: string): string {
  const normalised = raw.replace(",", ".").replace(/[^\d.]/g, "");
  const [whole, ...rest] = normalised.split(".");
  return rest.length ? `${whole}.${rest.join("")}` : whole;
}
