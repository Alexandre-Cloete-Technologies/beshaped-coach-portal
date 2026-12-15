/** A day as YYYY-MM-DD on the coach's own clock (toISOString would give the UTC day). */
export function localDateString(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function daysAgo(n: number): Date {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d;
}

/** Reads YYYY-MM-DD as a local day (new Date("2026-11-30") would read it as UTC midnight). */
export function parseLocalDate(value: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

export function formatDate(d: Date, locale: "en" | "af" = "en"): string {
  return d.toLocaleDateString(locale === "af" ? "af-ZA" : undefined, { day: "numeric", month: "short", year: "numeric" });
}

/** "today", "yesterday", "5 days ago" for a past local day, in the words given (so it can be translated). */
export function relativeDay(
  d: Date,
  words: { today: string; yesterday: string; daysAgo: (n: number) => string }
): string {
  const startOf = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((startOf(new Date()) - startOf(d)) / 86_400_000);
  if (days <= 0) return words.today;
  if (days === 1) return words.yesterday;
  return words.daysAgo(days);
}
