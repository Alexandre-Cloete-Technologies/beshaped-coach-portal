import type { Sex } from "./fields";

export const BMI_BANDS = [
  { label: "Underweight", min: 0, max: 18.5 },
  { label: "Normal", min: 18.5, max: 25 },
  { label: "Overweight", min: 25, max: 30 },
  { label: "Obesity class 1", min: 30, max: 35 },
  { label: "Obesity class 2", min: 35, max: 40 },
  { label: "Obesity class 3", min: 40, max: Infinity },
] as const;

function positive(value: string): number | null {
  const n = parseFloat(value);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** BMI = weight (kg) / height (m)², with the band it falls in; null until both values are in. */
export function computeBmi(heightCm: string, weightKg: string): { value: number; band: number } | null {
  const h = positive(heightCm);
  const w = positive(weightKg);
  if (h === null || w === null) return null;
  const value = w / (h / 100) ** 2;
  if (!Number.isFinite(value)) return null;
  const band = BMI_BANDS.findIndex((b) => value < b.max);
  return { value, band };
}

/** Sum of the skinfolds that are filled in (mm), and how many that is. */
export function skinfoldSum(values: string[]): { sum: number; count: number } {
  let sum = 0;
  let count = 0;
  for (const v of values) {
    const n = positive(v);
    if (n !== null) {
      sum += n;
      count += 1;
    }
  }
  return { sum, count };
}

/**
 * Body fat % from the Jackson-Pollock 7-site equations (Jackson & Pollock 1978, Jackson et al. 1980), converted
 * from body density with the Siri equation. Needs sex, age and all seven sites; null otherwise.
 */
export function jacksonPollock7BodyFat(sex: Sex | "", age: string, skinfolds: string[]): number | null {
  const years = positive(age);
  const { sum, count } = skinfoldSum(skinfolds);
  if (!sex || years === null || count !== 7) return null;
  const density =
    sex === "male"
      ? 1.112 - 0.00043499 * sum + 0.00000055 * sum ** 2 - 0.00028826 * years
      : 1.097 - 0.00046971 * sum + 0.00000056 * sum ** 2 - 0.00012828 * years;
  const bodyFat = 495 / density - 450;
  return Number.isFinite(bodyFat) && bodyFat > 0 ? bodyFat : null;
}
