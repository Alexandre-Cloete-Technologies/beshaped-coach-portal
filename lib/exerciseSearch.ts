/** The one search over exercises, so every list finds the same ones. */

/** Lower-case words without accents or punctuation: "Push-Up  (Wide)" gives push, up, wide. */
function words(text: string): string[] {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f'’]/g, "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

/** An English word without its plural ending: triceps and tricep, calves and calf, flyes and fly come out the same. */
function singular(word: string): string {
  if (word.length < 3 || word.endsWith("ss")) return word;
  if (word.endsWith("lves")) return word.slice(0, -3) + "f";
  if (/(ies|yes)$/.test(word) && word.length > 4) return word.slice(0, -3) + "y";
  if (/(ss|sh|ch|x)es$/.test(word)) return word.slice(0, -2);
  return word.endsWith("s") ? word.slice(0, -1) : word;
}

/**
 * Whether `texts` (a name, muscle group, equipment…) match what was typed. Extra spaces, hyphens, accents, word order
 * and singular or plural don't matter, but every typed word has to be found. An empty search matches everything.
 */
export function matchesSearch(query: string, texts: Array<string | null | undefined>): boolean {
  const typed = words(query);
  if (typed.length === 0) return true;
  const perText = texts.map((t) => words(t ?? ""));
  const all = perText.flat();
  const found = typed.every((q) => {
    const one = singular(q);
    return all.some((w) => w.includes(q) || singular(w) === one || (one.length >= 3 && w.startsWith(one)));
  });
  if (found) return true;
  // "pushup" for "Push-Up", "pull down" for "Pulldown".
  const joined = singular(typed.join(""));
  return joined.length >= 4 && perText.some((t) => t.join("").includes(joined));
}

/** An exercise against what was typed: its name, muscle group, muscles and equipment, in English and as shown. */
export function matchesExercise(
  query: string,
  exercise: { name: string; muscleGroup: string; equipment: string; musclesInvolved?: string[] },
  labels: { groups: Record<string, string>; equipment: Record<string, string>; muscles: Record<string, string> }
): boolean {
  const muscles = exercise.musclesInvolved ?? [];
  return matchesSearch(query, [
    exercise.name,
    exercise.muscleGroup,
    exercise.equipment,
    ...muscles,
    labels.groups[exercise.muscleGroup],
    labels.equipment[exercise.equipment],
    ...muscles.map((m) => labels.muscles[m]),
  ]);
}
