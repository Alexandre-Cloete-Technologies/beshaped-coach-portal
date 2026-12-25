/**
 * Emulator-only seed for testing coach-portal login and scoping (BSF-71).
 *
 * Creates two coaches, one admin, clients for each coach, one client-only account (no role claim),
 * a few unassigned/legacy clients, programs, userPrograms and logs, and nutrition data: the system foods (from
 * beshaped-backend/data/system-foods.json), coach foods, saved meals, plan templates by two coaches, and for
 * client-a-01 an active and a stopped plan with a week of day logs, and three assessments. Safe to re-run: fixed IDs,
 * overwritten each time. Logs and links use the 2026-10-19 shapes (workoutLogs data contract): id strings
 * for userId/programId, program log ids by workoutLogId(), timeStartedAt/timeCompletedAt.
 *
 * Refuses to run unless both emulator hosts are set, so it can never write to a real project:
 *   FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 npm run seed:emulator
 */
import { readFileSync } from "node:fs";
import { initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore, Timestamp } from "firebase-admin/firestore";

const PROJECT_ID = "demo-beshaped"; // matches beshaped-backend/.firebaserc "default"
// Test-only password for every seeded account. Emulator data only.
const TEST_PASSWORD = "beshaped-test-1";

if (!process.env.FIRESTORE_EMULATOR_HOST || !process.env.FIREBASE_AUTH_EMULATOR_HOST) {
  console.error(
    "Refusing to run: set FIRESTORE_EMULATOR_HOST and FIREBASE_AUTH_EMULATOR_HOST to the local emulators."
  );
  process.exit(1);
}
// Never pick up a real service account, even by accident.
delete process.env.GOOGLE_APPLICATION_CREDENTIALS;

const app = initializeApp({ projectId: PROJECT_ID });
const auth = getAuth(app);
const db = getFirestore(app);

const now = Timestamp.now();
const daysAgo = (n) => Timestamp.fromMillis(Date.now() - n * 24 * 60 * 60 * 1000);
const dateKey = (ts) => ts.toDate().toISOString().slice(0, 10);

async function upsertAuthUser({ uid, email, displayName, role }) {
  try {
    await auth.updateUser(uid, { email, displayName, password: TEST_PASSWORD });
  } catch (err) {
    if (err.code !== "auth/user-not-found") throw err;
    await auth.createUser({ uid, email, displayName, password: TEST_PASSWORD });
  }
  await auth.setCustomUserClaims(uid, role ? { role } : null);
}

// --- Accounts -------------------------------------------------------------------------------
const staff = [
  { uid: "coach-a", email: "coach-a@beshaped.test", displayName: "Coach Anna", role: "coach" },
  { uid: "coach-b", email: "coach-b@beshaped.test", displayName: "Coach Ben", role: "coach" },
  { uid: "admin", email: "admin@beshaped.test", displayName: "Admin Dewald", role: "admin" },
];

// Coach A gets 17 clients.
const clients = [
  ...Array.from({ length: 17 }, (_, i) => {
    const n = String(i + 1).padStart(2, "0");
    return { uid: `client-a-${n}`, displayName: `Anna Client ${n}`, assignedCoachId: "coach-a" };
  }),
  { uid: "client-b-01", displayName: "Ben Client 01", assignedCoachId: "coach-b" },
  { uid: "client-b-02", displayName: "Ben Client 02", assignedCoachId: "coach-b" },
  // Data shapes seen before BSF-71: only an admin should see these.
  { uid: "client-unassigned", displayName: "Unassigned Client", assignedCoachId: undefined },
  { uid: "client-legacy-name", displayName: "Legacy Name Client", assignedCoachId: "Dewald" },
  {
    uid: "client-legacy-ref",
    displayName: "Legacy Ref Client",
    assignedCoachId: db.doc("users/coach-a"),
  },
];
// A real client of Coach A with no role claim: can use the mobile app, must be refused by the portal.
const clientOnly = {
  uid: "client-only",
  email: "client-only@beshaped.test",
  displayName: "Client Only",
  assignedCoachId: "coach-a",
};

// --- Catalogue ------------------------------------------------------------------------------
const exercises = [
  { id: "ex-squat", name: "Back Squat", muscleGroup: "Legs" },
  { id: "ex-bench", name: "Bench Press", muscleGroup: "Chest" },
  { id: "ex-row", name: "Barbell Row", muscleGroup: "Back" },
];

function programWorkout(weekNumber, dayNumber, workoutName, exerciseIds) {
  return {
    dayNumber,
    weekNumber,
    workoutName,
    isRestDay: false,
    workoutId: null,
    exercises: exerciseIds.map((exerciseId, order) => ({
      exerciseId,
      exerciseName: exercises.find((e) => e.id === exerciseId).name,
      musclesInvolved: [],
      order,
      sets: 3,
      repsRange: "8-10",
      restPeriod: "90s",
      notes: null,
    })),
  };
}

// A phase as the builder stores it: durationWeeks × 7 days, empty days included (useProgramEditor.ts).
function phaseWorkouts(durationWeeks, workouts) {
  return Array.from({ length: durationWeeks * 7 }, (_, i) => {
    const weekNumber = Math.floor(i / 7) + 1;
    const dayNumber = (i % 7) + 1;
    return (
      workouts.find((w) => w.weekNumber === weekNumber && w.dayNumber === dayNumber) ?? {
        dayNumber, weekNumber, isRestDay: false, workoutId: null, workoutName: null, exercises: [],
      }
    );
  });
}

const programs = [
  {
    id: "prog-strength",
    name: "Strength Foundations",
    accessType: "assigned",
    durationWeeks: 2,
    workouts: [
      programWorkout(1, 1, "Lower", ["ex-squat"]),
      programWorkout(1, 2, "Upper", ["ex-bench", "ex-row"]),
      programWorkout(2, 1, "Lower B", ["ex-squat"]),
      programWorkout(2, 2, "Upper B", ["ex-bench", "ex-row"]),
    ],
  },
  {
    id: "prog-free",
    name: "Free Starter Plan",
    accessType: "free",
    durationWeeks: 1,
    workouts: [programWorkout(1, 1, "Full Body", ["ex-squat", "ex-bench"])],
  },
];

// Same rule as lib/workoutLogSeed.ts (workoutLogId) and the app's lib/workout-logs.ts.
const workoutLogId = (userId, programId, phaseId, w) =>
  `${userId}_${programId}_r1_${phaseId}_w${w.weekNumber}d${w.dayNumber}`;

const logExercises = (w, done) =>
  w.exercises.map((ex) => ({
    exerciseId: ex.exerciseId,
    exerciseName: ex.exerciseName,
    order: ex.order,
    targetSets: ex.sets,
    targetReps: ex.repsRange,
    restPeriod: ex.restPeriod,
    notes: null,
    sets: [1, 2, 3].map((setNumber) =>
      done
        ? { setNumber, weight: 60, reps: 8, completed: true, timestamp: null, notes: null }
        : { setNumber, weight: 0, reps: 0, completed: false, timestamp: null, notes: null }
    ),
  }));

async function seed() {
  for (const s of staff) {
    await upsertAuthUser(s);
    await db.doc(`users/${s.uid}`).set({
      displayName: s.displayName,
      username: s.displayName,
      email: s.email,
      role: s.role,
      createdAt: now,
    });
  }

  for (const e of exercises) {
    await db.doc(`exercises/${e.id}`).set({
      name: e.name,
      muscleGroup: e.muscleGroup,
      description: "",
      primaryMuscles: [e.muscleGroup],
      secondaryMuscles: [],
      createdBy: "admin",
      createdAt: now,
    });
  }

  for (const p of programs) {
    await db.doc(`programs/${p.id}`).set({
      name: p.name,
      description: `${p.name} (seed)`,
      accessType: p.accessType,
      price: null,
      difficulty: "beginner",
      totalDuration: p.durationWeeks,
      daysPerWeek: p.workouts.filter((w) => w.weekNumber === 1).length,
      isActive: true,
      createdBy: "admin",
      createdAt: now,
      phases: [
        {
          phaseId: `${p.id}-phase-1`,
          name: "Phase 1",
          description: "",
          order: 0,
          durationWeeks: p.durationWeeks,
          focusAreas: [],
          workouts: phaseWorkouts(p.durationWeeks, p.workouts),
        },
      ],
    });
  }

  await db.doc("workouts/wo-push").set({
    name: "Push Day",
    description: null,
    createdBy: "coach-a",
    createdByRole: "coach",
    exercises: [{ exerciseId: "ex-bench", exerciseName: "Bench Press", order: 0, targetSets: 3, targetReps: "8-10" }],
    tags: ["push"],
    estimatedDuration: 45,
    createdAt: now,
    updatedAt: now,
  });

  await upsertAuthUser({ ...clientOnly, role: null });
  const allClients = [...clients, clientOnly];

  for (const [i, c] of allClients.entries()) {
    const email = c.email ?? `${c.uid}@beshaped.test`;
    if (!c.email) await upsertAuthUser({ uid: c.uid, email, displayName: c.displayName, role: null });

    const program = programs[i % 2 === 0 ? 0 : 1];
    const programRef = db.doc(`programs/${program.id}`);
    const userRef = db.doc(`users/${c.uid}`);

    const userDoc = {
      displayName: c.displayName,
      username: c.displayName,
      email,
      role: "client",
      goals: "Get stronger",
      profilePhoto: "",
      currentProgram: programRef,
      availablePrograms: [programRef],
      createdAt: daysAgo(30),
      lastActive: now,
    };
    if (c.assignedCoachId !== undefined) userDoc.assignedCoachId = c.assignedCoachId;
    await userRef.set(userDoc);

    await db.doc(`userPrograms/up-${c.uid}`).set({
      userId: c.uid,
      programId: program.id,
      programName: program.name,
      status: "active",
      currentPhase: 1,
      currentWeek: 1,
      currentDay: 2,
      totalWorkoutsCompleted: 1,
      totalWorkoutsInProgram: program.workouts.length,
      createdAt: daysAgo(14),
    });

    // As the portal seeds them: one log per program day, the first one completed, the rest scheduled.
    for (const [k, w] of program.workouts.entries()) {
      const done = k === 0;
      const sets = done ? 3 * w.exercises.length : 0;
      await db.doc(`workoutLogs/${workoutLogId(c.uid, program.id, `${program.id}-phase-1`, w)}`).set({
        userId: c.uid,
        sourceType: "program",
        programId: program.id,
        programName: program.name,
        round: 1,
        phaseId: `${program.id}-phase-1`,
        phaseNumber: 1,
        weekNumber: w.weekNumber,
        dayNumber: w.dayNumber,
        workoutName: w.workoutName,
        status: done ? "completed" : "to-be-completed",
        timeStartedAt: done ? daysAgo(2) : null,
        timeCompletedAt: done ? daysAgo(2) : null,
        dateCompleted: done ? daysAgo(2) : null,
        totalDuration: done ? 3600 : null,
        exercises: logExercises(w, done),
        totalVolume: done ? 480 * sets : 0,
        totalSets: sets,
        totalReps: done ? 8 * sets : 0,
        personalBests: [],
        notes: null,
      });
    }

    const eatenAt = daysAgo(0);
    await db.doc(`nutritionLogs/nl-${c.uid}`).set({
      userId: c.uid,
      meal: "lunch",
      eatenAt,
      date: dateKey(eatenAt),
      notes: `Seed lunch for ${c.displayName}`,
      photoUrl: "",
      storagePath: "",
      createdAt: eatenAt,
      updatedAt: eatenAt,
    });

    for (const [j, weight] of [80 + (i % 5), 79 + (i % 5)].entries()) {
      const taken = daysAgo(7 - j * 7);
      await db.doc(`bodyWeightLogs/bw-${c.uid}-${j}`).set({
        userId: c.uid,
        weight,
        weightUnit: "kg",
        dateOfBodyWeightRecord: taken,
        photoTakenDate: taken,
        notes: null,
        createdAt: taken,
      });
    }
  }

  console.log(
    `Seeded ${staff.length} staff, ${allClients.length} clients (${clients.filter((c) => c.assignedCoachId === "coach-a").length + 1} for coach-a), ` +
      `${programs.length} programs into ${PROJECT_ID}. Password for every account: see TEST_PASSWORD in this file.`
  );
}

// ---- Nutrition (foodItems, savedMeals, nutritionPlans, coachSettings, userNutritionPlans, nutritionDayLogs) ----
// System foods come from beshaped-backend/data/system-foods.json (the same file `npm run seed:foods` uses there).

const SYSTEM_FOODS_FILE = new URL("../../beshaped-backend/data/system-foods.json", import.meta.url);

const round1 = (n) => Math.round(n * 10) / 10;
const macrosFor = (food, grams) => ({
  calories: round1((food.per100g.calories * grams) / 100),
  protein: round1((food.per100g.protein * grams) / 100),
  carbs: round1((food.per100g.carbs * grams) / 100),
  fat: round1((food.per100g.fat * grams) / 100),
});
const sumMacros = (list) =>
  list.reduce(
    (t, m) => ({
      calories: round1(t.calories + m.calories),
      protein: round1(t.protein + m.protein),
      carbs: round1(t.carbs + m.carbs),
      fat: round1(t.fat + m.fat),
    }),
    { calories: 0, protein: 0, carbs: 0, fat: 0 }
  );

/** A plan item: grams of a food, with optional alternatives (["food-id", grams] pairs). */
const item = (id, foodId, grams, alternatives = []) => ({
  id,
  foodId,
  grams,
  amountMode: "grams",
  amount: grams,
  ...(alternatives.length
    ? { alternatives: alternatives.map(([altFood, altGrams], i) => ({ id: `${id}-alt${i + 1}`, foodId: altFood, grams: altGrams, amountMode: "grams", amount: altGrams })) }
    : {}),
});

const trainingDay = {
  id: "day-training",
  name: "Training day",
  weekdays: [0, 2, 4],
  goals: { calories: 2600, protein: 180, carbs: 300, fat: 70 },
  meals: [
    { id: "m-t-1", name: "Breakfast", items: [item("t1-oats", "oats", 80), item("t1-egg", "whole-egg", 150), item("t1-banana", "banana", 120)] },
    {
      id: "m-t-2",
      name: "Lunch",
      timing: "12:30",
      items: [item("t2-chicken", "chicken-breast", 180, [["hake", 220], ["tofu", 250]]), item("t2-rice", "white-rice", 250, [["sweet-potato", 300]]), item("t2-broc", "broccoli", 120)],
    },
    { id: "m-t-3", name: "Post-workout snack", timing: "Within 1 h after training", items: [item("t3-whey", "whey", 35), item("t3-milk", "milk", 300)] },
    { id: "m-t-4", name: "Dinner", items: [item("t4-beef", "beef-steak", 200), item("t4-potato", "potato", 300), item("t4-veg", "mixed-veg", 150), item("t4-oil", "olive-oil", 10)] },
  ],
};
const restDay = {
  id: "day-rest",
  name: "Rest day",
  weekdays: [1, 3, 5, 6],
  goals: { calories: 2200, protein: 180, carbs: 200, fat: 75 },
  meals: [
    { id: "m-r-1", name: "Breakfast", items: [item("r1-yogurt", "greek-yogurt", 250), item("r1-berries", "blueberries", 100), item("r1-almonds", "almonds", 25)] },
    { id: "m-r-2", name: "Lunch", items: [item("r2-tuna", "tuna", 150), item("r2-bread", "wholewheat-bread", 80), item("r2-avo", "avocado", 60)] },
    { id: "m-r-3", name: "Dinner", items: [item("r3-salmon", "salmon", 180, [["chicken-breast", 200]]), item("r3-rice", "brown-rice", 180), item("r3-spinach", "spinach", 80)] },
  ],
};

const planTemplateA = {
  name: "Lean bulk: training and rest days",
  days: [trainingDay, restDay],
  notes: "Coach-only: bump carbs by 30 g on training days if weight stalls for two weeks.",
  clientMessage: { goalType: "muscle-gain", goal: "Reach 82 kg by March", message: "Eat the training-day plan on gym days. Weigh in every Monday." },
  guidelines: [
    { id: "g-water", title: "Water", text: "3 litres a day, more on training days." },
    { id: "g-treats", title: "Treats", text: "One treat meal a week, on a training day." },
  ],
  supplements: [{ id: "s-creatine", name: "Creatine", dose: "5 g", timing: "Any time, daily" }],
  supplementsFromCoach: false,
};

const planTemplateB = {
  name: "Cut 1800",
  days: [
    {
      id: "day-every",
      name: "",
      weekdays: [0, 1, 2, 3, 4, 5, 6],
      goals: { calories: 1800, protein: 160 },
      meals: [
        { id: "m-c-1", name: "Breakfast", items: [item("c1-egg", "egg-white", 200), item("c1-bread", "sourdough", 60)] },
        { id: "m-c-2", name: "Lunch", items: [item("c2-chicken", "chicken-breast", 150), item("c2-veg", "green-beans", 150)] },
        { id: "m-c-3", name: "Dinner", items: [item("c3-hake", "hake", 200), item("c3-potato", "sweet-potato", 200)] },
      ],
    },
  ],
  notes: "",
  guidelines: [],
  supplements: [],
  supplementsFromCoach: false,
};

/** The client's copy, as clientPlans.resolvePlan writes it (names and macros filled in, no coach notes). */
function resolvePlanForClient(plan, foods) {
  const option = (o) => {
    const food = foods.get(o.foodId);
    if (!food) throw new Error(`Seed plan uses unknown food ${o.foodId}`);
    const opt = { id: o.id, foodId: o.foodId, name: food.name, grams: o.grams, amountMode: o.amountMode, amount: o.amount, macros: macrosFor(food, o.grams) };
    if (food.nameAf) opt.nameAf = food.nameAf;
    return opt;
  };
  const logMeal = (name, i, count) => {
    const lower = name.toLowerCase();
    if (lower.includes("breakfast")) return "breakfast";
    if (lower.includes("lunch")) return "lunch";
    if (lower.includes("dinner")) return "dinner";
    if (lower.includes("snack")) return "snack";
    return i === 0 ? "breakfast" : i === count - 1 ? "dinner" : "snack";
  };
  return {
    name: plan.name,
    ...(plan.clientMessage ? { clientMessage: plan.clientMessage } : {}),
    guidelines: plan.guidelines,
    supplements: plan.supplements,
    supplementsFromCoach: plan.supplementsFromCoach,
    days: plan.days.map((day) => ({
      id: day.id,
      name: day.name,
      weekdays: day.weekdays,
      ...(day.goals ? { goals: day.goals } : {}),
      meals: day.meals.map((meal, i) => ({
        id: meal.id,
        name: meal.name,
        ...(meal.timing ? { timing: meal.timing } : {}),
        logMeal: logMeal(meal.name, i, day.meals.length),
        entries: meal.items.map((it) => ({ id: it.id, options: [it, ...(it.alternatives ?? [])].map(option) })),
      })),
    })),
  };
}

async function seedNutrition() {
  let systemFoods;
  try {
    systemFoods = JSON.parse(readFileSync(SYSTEM_FOODS_FILE, "utf8"));
  } catch (err) {
    console.warn(`Skipping nutrition seed: can't read ${SYSTEM_FOODS_FILE.pathname} (${err.message}).`);
    return;
  }

  const foods = new Map();
  let batch = db.batch();
  for (const f of systemFoods) {
    const { id, ...fields } = f;
    foods.set(id, f);
    batch.set(db.doc(`foodItems/${id}`), {
      ...fields,
      source: "system",
      archived: false,
      createdBy: "system",
      createdByRole: "admin",
      createdAt: now,
      updatedAt: now,
    });
  }
  const coachFoods = [
    { id: "seed-coach-a-protein-bar", name: "Protein bar (Anna's pick)", category: "Protein", per100g: { calories: 380, protein: 33, carbs: 35, fat: 12 }, gramsPerPiece: 60, createdBy: "coach-a", createdByRole: "coach" },
    { id: "seed-coach-a-rusks", name: "Buttermilk rusks", category: "Grains", per100g: { calories: 430, protein: 8, carbs: 65, fat: 15 }, gramsPerPiece: 35, createdBy: "coach-a", createdByRole: "coach", archived: true },
    { id: "seed-coach-b-wrap", name: "High-fibre wrap", category: "Grains", per100g: { calories: 290, protein: 9, carbs: 45, fat: 7 }, gramsPerPiece: 62, createdBy: "coach-b", createdByRole: "coach" },
  ];
  for (const { id, archived, ...fields } of coachFoods) {
    foods.set(id, { id, ...fields });
    batch.set(db.doc(`foodItems/${id}`), { ...fields, source: "coach", archived: archived === true, createdAt: daysAgo(20), updatedAt: daysAgo(20) });
  }
  await batch.commit();

  batch = db.batch();
  const meals = [
    { id: "seed-meal-a-oats", name: "Protein oats", category: "breakfast", items: [item("ma1-oats", "oats", 60), item("ma1-whey", "whey", 30), item("ma1-banana", "banana", 100)], createdBy: "coach-a", createdByRole: "coach" },
    { id: "seed-meal-a-bowl", name: "Chicken rice bowl", category: "lunch", items: [item("ma2-chicken", "chicken-breast", 150), item("ma2-rice", "basmati", 200), item("ma2-avo", "avocado", 50)], createdBy: "coach-a", createdByRole: "coach" },
    { id: "seed-meal-b-wrap", name: "Tuna wrap", category: "lunch", items: [item("mb1-wrap", "seed-coach-b-wrap", 62), item("mb1-tuna", "tuna", 120)], createdBy: "coach-b", createdByRole: "coach" },
  ];
  for (const { id, ...fields } of meals) batch.set(db.doc(`savedMeals/${id}`), { ...fields, createdAt: daysAgo(10), updatedAt: daysAgo(3) });

  batch.set(db.doc("nutritionPlans/seed-plan-a-bulk"), { ...planTemplateA, createdBy: "coach-a", createdByRole: "coach", createdAt: daysAgo(30), updatedAt: daysAgo(2) });
  batch.set(db.doc("nutritionPlans/seed-plan-b-cut"), { ...planTemplateB, createdBy: "coach-b", createdByRole: "coach", createdAt: daysAgo(25), updatedAt: daysAgo(5) });

  batch.set(db.doc("coachSettings/coach-a"), {
    nutritionDefaults: {
      guidelines: [
        { title: "Water", text: "Aim for 2.5–3 litres a day." },
        { title: "Coffee and tea", text: "Up to 3 cups, no sugar." },
      ],
      message: "Here's your plan. Message me in the app if anything doesn't work for you.",
    },
    updatedAt: now,
  });

  // client-a-01: an older plan (stopped) and the current one, with a week of ticks.
  const clientId = "client-a-01";
  const archivedContent = resolvePlanForClient({ ...planTemplateB, name: "Starter cut" }, foods);
  batch.set(db.doc("userNutritionPlans/seed-unp-a01-old"), {
    ...archivedContent,
    userId: clientId,
    sourcePlanId: null,
    status: "archived",
    assignedBy: "coach-a",
    assignedAt: daysAgo(40),
    archivedAt: daysAgo(14),
    updatedAt: daysAgo(14),
    updatedBy: "coach-a",
  });
  const activeContent = resolvePlanForClient(planTemplateA, foods);
  batch.set(db.doc("userNutritionPlans/seed-unp-a01"), {
    ...activeContent,
    userId: clientId,
    sourcePlanId: "seed-plan-a-bulk",
    status: "active",
    assignedBy: "coach-a",
    assignedAt: daysAgo(14),
    updatedAt: daysAgo(1),
    updatedBy: "coach-a",
  });

  // Ticks for the last 7 days, skipping two days. Day keys use the local date, as the app does.
  const localKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const share = [1, 0.85, null, 0.6, 1, null, 0.4]; // oldest first; null = nothing ticked
  for (let back = 6; back >= 0; back--) {
    const fraction = share[6 - back];
    if (fraction === null) continue;
    const today = new Date();
    const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() - back);
    const weekday = (date.getDay() + 6) % 7;
    const day = activeContent.days.find((d) => d.weekdays.includes(weekday)) ?? activeContent.days[0];
    const entries = day.meals.flatMap((m) => m.entries);
    const ticked = entries.slice(0, Math.round(entries.length * fraction));
    // Take the second option where there is one on even days, to show choices being used.
    const eaten = Object.fromEntries(ticked.map((e, i) => [e.id, e.options[i % 2 === 0 && e.options[1] ? 1 : 0].id]));
    const eatenMacros = sumMacros(ticked.map((e) => e.options.find((o) => o.id === eaten[e.id]).macros));
    const targets = { calories: day.goals.calories, protein: day.goals.protein, carbs: day.goals.carbs, fat: day.goals.fat };
    const key = localKey(date);
    batch.set(db.doc(`nutritionDayLogs/${clientId}_seed-unp-a01_${key}`), {
      userId: clientId,
      userNutritionPlanId: "seed-unp-a01",
      date: key,
      dayTypeId: day.id,
      eaten,
      eatenMacros,
      targets,
      updatedAt: Timestamp.fromDate(new Date(date.getTime() + 20 * 60 * 60 * 1000)),
    });
  }
  await batch.commit();

  console.log(
    `Seeded nutrition: ${systemFoods.length} system foods, ${coachFoods.length} coach foods, ${meals.length} meals, 2 plan templates, ` +
      `2 plans for ${clientId} (one active) with day logs.`
  );
}

// Three made-up assessments for client-a-01 (shape: app/assessment/lib/store.ts). The first has no body fat: not all
// seven skinfolds were measured.
async function seedAssessments() {
  const batch = db.batch();
  const days = [
    { back: 120, weightKg: 74, waist: 82, folds: { triceps: 20, abdominal: 24, thigh: 26 } },
    { back: 60, weightKg: 72, waist: 79, folds: [14, 14, 19, 16, 22, 18, 24], bodyFatPercent: 24.5 },
    { back: 7, weightKg: 70.5, waist: 76.5, folds: [12, 12, 17, 14, 19, 15, 21], bodyFatPercent: 21.9 },
  ];
  const sites = ["chest", "midaxillary", "triceps", "subscapular", "abdominal", "suprailiac", "thigh"];
  days.forEach(({ back, weightKg, waist, folds, bodyFatPercent }, i) => {
    batch.set(db.doc(`assessments/seed-assessment-a01-${i + 1}`), {
      userId: "client-a-01",
      date: dateKey(daysAgo(back)),
      sex: "female",
      age: 32,
      heightCm: 170,
      weightKg,
      circumferencesCm: { waist, hip: waist + 20, leftThigh: 54 - i, rightThigh: 54.5 - i },
      skinfoldsMm: Array.isArray(folds) ? Object.fromEntries(sites.map((s, n) => [s, folds[n]])) : folds,
      results: {
        bmi: Math.round((weightKg / 1.7 ** 2) * 10) / 10,
        ...(bodyFatPercent ? { bodyFatPercent, bodyFatMethod: "jackson-pollock-7-siri" } : {}),
      },
      ...(i === 2 ? { observations: "Waist down again. Sleeping better." } : {}),
      createdBy: "coach-a",
      createdByRole: "coach",
      createdAt: daysAgo(back),
      updatedBy: "coach-a",
      updatedAt: daysAgo(back),
    });
  });
  await batch.commit();
  console.log(`Seeded ${days.length} assessments for client-a-01.`);
}

seed()
  .then(seedNutrition)
  .then(seedAssessments)
  .then(
    () => process.exit(0),
    (err) => {
      console.error(err);
      process.exit(1);
    }
  );
