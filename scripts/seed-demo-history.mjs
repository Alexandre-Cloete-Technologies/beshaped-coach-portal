/**
 * Adds a few weeks of history to one emulator client so the client page has something to chart. Every doc has the
 * shape the mobile app (beshaped-app, `bespoke-fitness/fitness`) writes, so the page can't look better here than it
 * will with real clients:
 *
 * - workoutLogs: `completed` routine sessions (`sourceType: "routine"`, `routineName`, no program; `notes` is the
 *   routine's description) and one `in-progress` session today. The app never writes `skipped`.
 * - bodyWeightLogs: weekly weigh-ins (kg; no photos, the app keeps those apart).
 * - progressPhotos: one a fortnight (`photoTakenAt`, `url`).
 * - nutritionLogs: meal photos (`meal`, `eatenAt`, `date` YYYY-MM-DD, `photoUrl`).
 *
 * Images are small inline SVGs (data URLs) so nothing has to be uploaded; the app stores JPEGs in Storage.
 * Only touches `demo-history-*` docs, and replaces the ones from an earlier run. Run it against a running emulator
 * after `seed:emulator`:
 *
 *   FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 node scripts/seed-demo-history.mjs [clientUid]
 */
import { initializeApp } from "firebase-admin/app";
import { FieldPath, getFirestore, Timestamp } from "firebase-admin/firestore";

if (!process.env.FIRESTORE_EMULATOR_HOST) {
  console.error("Set FIRESTORE_EMULATOR_HOST: this script only writes to the emulator.");
  process.exit(1);
}

const uid = process.argv[2] || "client-a-01";
const prefix = `demo-history-${uid}-`;
initializeApp({ projectId: "demo-beshaped" });
const db = getFirestore();

const at = (daysAgo, hour = 7, minute = 30) => {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  d.setHours(hour, minute, 0, 0);
  return d;
};
const dateKey = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** A plain placeholder picture with a label, as a data URL. */
const picture = (label, hue, w = 300, h = 400) =>
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">` +
      `<rect width="100%" height="100%" fill="hsl(${hue} 30% 86%)"/>` +
      `<text x="50%" y="50%" text-anchor="middle" font-family="sans-serif" font-size="22" fill="hsl(${hue} 30% 30%)">${label}</text></svg>`
  );

// Drop what an earlier run wrote (it may have had other ids or shapes).
for (const name of ["workoutLogs", "bodyWeightLogs", "progressPhotos", "nutritionLogs"]) {
  const old = await db
    .collection(name)
    .where(FieldPath.documentId(), ">=", prefix)
    .where(FieldPath.documentId(), "<", `${prefix}`)
    .get();
  if (!old.empty) {
    const batch = db.batch();
    old.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();
  }
}

const ROUTINES = {
  upper: { name: "Upper", description: "Push and pull, upper body." },
  lower: { name: "Lower", description: "Squat day with core work." },
};

// Two routines, loads going up over the weeks; a gap week like real clients have.
const sessions = [
  { daysAgo: 52, routine: "upper", ex: [["Bench Press", 50, 8], ["Barbell Row", 45, 10]] },
  { daysAgo: 49, routine: "lower", ex: [["Back Squat", 60, 8]] },
  { daysAgo: 45, routine: "upper", ex: [["Bench Press", 52.5, 8], ["Barbell Row", 47.5, 10]] },
  { daysAgo: 38, routine: "lower", ex: [["Back Squat", 65, 8]] },
  { daysAgo: 31, routine: "upper", ex: [["Bench Press", 55, 8], ["Barbell Row", 50, 8]] },
  { daysAgo: 28, routine: "lower", ex: [["Back Squat", 70, 6], ["Plank", 0, 60]] },
  { daysAgo: 24, routine: "upper", ex: [["Bench Press", 55, 10], ["Barbell Row", 50, 10]] },
  { daysAgo: 21, routine: "lower", ex: [["Back Squat", 72.5, 6]] },
  { daysAgo: 14, routine: "upper", ex: [["Bench Press", 57.5, 8], ["Barbell Row", 52.5, 8]] },
  { daysAgo: 10, routine: "lower", ex: [["Back Squat", 75, 5]] },
  { daysAgo: 5, routine: "upper", ex: [["Bench Press", 60, 6], ["Barbell Row", 55, 8]] },
  { daysAgo: 0, routine: "lower", inProgress: true, ex: [["Back Squat", 77.5, 5]] },
];

const batch = db.batch();
sessions.forEach((s, i) => {
  const routine = ROUTINES[s.routine];
  const start = at(s.daysAgo);
  const end = new Date(start.getTime() + (50 + (i % 3) * 10) * 60_000);
  const exercises = s.ex.map(([name, weight, reps], order) => ({
    exerciseId: name.toLowerCase().replace(/\s+/g, "-"),
    exerciseName: name,
    order: order + 1,
    targetSets: 3,
    targetReps: String(reps),
    restPeriod: "60s",
    notes: null,
    sets: Array.from({ length: 3 }, (_, k) => ({
      setNumber: k + 1,
      weight,
      reps,
      completed: s.inProgress ? k === 0 : true,
      timestamp: Timestamp.fromDate(end),
      notes: null,
    })),
  }));
  const done = exercises.flatMap((e) => e.sets).filter((x) => x.completed);
  const base = {
    userId: uid,
    sourceType: "routine",
    programId: null,
    routineId: `demo-${s.routine}`,
    routineSourceId: `demo-${s.routine}`,
    routineName: routine.name,
    exercises,
    personalBests: [],
    notes: routine.description,
  };
  batch.set(
    db.doc(`workoutLogs/${prefix}${i}`),
    s.inProgress
      ? {
          ...base,
          status: "in-progress",
          timeStartedAt: Timestamp.fromDate(start),
          timeCompletedAt: null,
          dateCompleted: null,
          totalDuration: null,
          totalVolume: 0,
          totalSets: 0,
          totalReps: 0,
        }
      : {
          ...base,
          status: "completed",
          timeStartedAt: Timestamp.fromDate(start),
          timeCompletedAt: Timestamp.fromDate(end),
          dateCompleted: Timestamp.fromDate(start),
          totalDuration: Math.round((end - start) / 1000),
          totalVolume: done.reduce((n, x) => n + x.weight * x.reps, 0),
          totalSets: done.length,
          totalReps: done.reduce((n, x) => n + x.reps, 0),
        }
  );
});

const weighIns = [84, 77, 70, 63, 56, 49, 42, 35, 28, 21, 14];
weighIns.forEach((daysAgo, i) => {
  const weight = Math.round((78.2 + i * 0.25 + (i % 3 === 0 ? 0.3 : 0)) * 10) / 10;
  batch.set(db.doc(`bodyWeightLogs/${prefix}${i}`), {
    userId: uid,
    dateOfBodyWeightRecord: Timestamp.fromDate(at(daysAgo, 6, 45)),
    weight,
    weightUnit: "kg",
    notes: null,
    createdAt: Timestamp.fromDate(at(daysAgo, 6, 46)),
  });
});

const photoDays = [56, 42, 28, 14];
photoDays.forEach((daysAgo, i) => {
  const taken = at(daysAgo, 6, 50);
  batch.set(db.doc(`progressPhotos/${prefix}${i}`), {
    userId: uid,
    photoTakenAt: Timestamp.fromDate(taken),
    createdAt: Timestamp.fromDate(taken),
    url: picture(`Progress ${dateKey(taken)}`, 150 + i * 20),
    storagePath: "",
    type: null,
    notes: null,
    unit: null,
  });
});

// Meal photos over the last week: most days, not every meal.
const meals = [
  [6, "breakfast"], [6, "lunch"], [5, "breakfast"], [5, "lunch"], [5, "dinner"],
  [3, "lunch"], [2, "breakfast"], [2, "dinner"], [1, "breakfast"], [1, "lunch"], [1, "snack"], [0, "breakfast"],
];
const MEAL_HOUR = { breakfast: 7, lunch: 13, dinner: 19, snack: 16 };
meals.forEach(([daysAgo, meal], i) => {
  const eatenAt = at(daysAgo, MEAL_HOUR[meal], 0);
  batch.set(db.doc(`nutritionLogs/${prefix}${i}`), {
    userId: uid,
    meal,
    eatenAt: Timestamp.fromDate(eatenAt),
    date: dateKey(eatenAt),
    notes: null,
    photoUrl: picture(meal, 30 + i * 10, 400, 400),
    storagePath: "",
    createdAt: Timestamp.fromDate(eatenAt),
    updatedAt: Timestamp.fromDate(eatenAt),
  });
});

await batch.commit();
console.log(
  `Added ${sessions.length} workouts, ${weighIns.length} weigh-ins, ${photoDays.length} progress photos and ` +
    `${meals.length} meal photos for ${uid}.`
);
