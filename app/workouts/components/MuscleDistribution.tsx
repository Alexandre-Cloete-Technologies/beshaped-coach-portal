"use client";

import { muscleGroupOrder } from "../lib/exercise";
import { useMessages } from "@/lib/i18n/LocaleProvider";
import { parseSets, type CreateWorkoutExercise } from "../lib/useWorkoutEditor";

/**
 * How the workout's sets split across muscle groups: one ranked bar per group, largest first, each bar its share
 * of all sets. Sets (not exercises) because that's training volume. A row counts once its sets are valid.
 */
export default function MuscleDistribution({ rows }: { rows: CreateWorkoutExercise[] }) {
  const copy = useMessages().workouts;
  const byGroup = new Map<string, { sets: number; exercises: string[] }>();
  let total = 0;
  for (const row of rows) {
    const sets = parseSets(row.sets);
    if (sets === null) continue;
    // Grouped by the stored English group (it orders and ties); shown translated below.
    const group = row.missing ? "Unknown" : row.muscleGroup || "Other";
    const entry = byGroup.get(group) ?? { sets: 0, exercises: [] };
    entry.sets += sets;
    entry.exercises.push(row.name);
    byGroup.set(group, entry);
    total += sets;
  }

  // Largest first; ties keep the usual muscle-group order.
  const groups = [...byGroup.entries()].sort(
    ([a, x], [b, y]) => y.sets - x.sets || muscleGroupOrder.indexOf(a) - muscleGroupOrder.indexOf(b)
  );

  return (
    <div>
      <p className="mb-2 text-xs font-medium text-muted-foreground">{copy.muscleBars}</p>
      {total === 0 ? (
        <p className="text-sm text-muted-foreground">{copy.muscleBarsEmpty}</p>
      ) : (
        <ul className="space-y-2.5" aria-label={copy.setsPerGroup}>
          {groups.map(([group, { sets, exercises }]) => {
            const share = sets / total;
            const pct = Math.round(share * 100);
            const label = group === "Unknown" ? copy.unknownGroup : (copy.groups[group] ?? group);
            return (
              <li key={group} title={`${label}: ${exercises.join(", ")}`}>
                <div className="flex items-baseline justify-between gap-2 text-sm">
                  <span className="truncate text-card-foreground">{label}</span>
                  <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                    {copy.setCount(sets)} · {pct}%
                  </span>
                </div>
                <div className="mt-1 h-2 overflow-hidden rounded-r bg-primary/10" aria-hidden="true">
                  <div className="h-full rounded-r bg-primary" style={{ width: `${share * 100}%` }} />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
