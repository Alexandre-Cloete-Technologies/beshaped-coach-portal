# beshaped-coach-portal — coach web portal

Where coaches manage clients, review workout/nutrition logs, comment, and build free/paid programs.
Workspace context and cross-repo rules: ../CLAUDE.md. Read the DB schema page in Notion before
any Firestore/Storage work.

## Stack
- Framework: Next.js 16.4.5 (App Router, React 19.2); pages are client components that call Firestore
  directly · UI: Tailwind v4 + shadcn/ui config (`components.json`, new-york), lucide-react icons
- Firebase: client SDK only (`lib/firebase/`); no Admin SDK, no server actions or API routes
- Hosting: Netlify site `beshaped-coach-portal` (https://beshaped-coach-portal.netlify.app): builds from `master`,
  deploy previews on PRs. Production env vars (`NEXT_PUBLIC_FIREBASE_*`, prod project) are set in Netlify;
  `NEXT_PUBLIC_USE_EMULATORS` must never be set there (the build refuses it). No `netlify.toml`.
- Default branch is `master` (the other three repos use `main`)

## Commands
- Dev: `npm run dev` · Build: `npm run build` · Typecheck: `npx tsc --noEmit` · Lint: `npm run lint` · Test: none
- Emulators: `npm run dev:emulators` + `npm run seed:emulator` (see README). `firebase-admin` is a devDependency
  for the seed script only; the app itself stays client-SDK-only.

## Structure
- `app/page.tsx`: dashboard · `app/clients/` list + `[id]/` (programs, workout history, nutrition, progress)
- `app/programs/`: list, `builder/`, `[id]/`; editor logic in `programs/lib/useProgramEditor.ts` (form shape +
  `toFirestorePayload`) and `programs/lib/workoutLogSync.ts` (rewrites clients' open workoutLogs when a program changes)
- `app/nutrition/`: plan templates (`NutritionBuilder`, also edits a client's copy at `client-plans/[id]`), meals,
  foods; data in `nutrition/lib/` (`foodItems`, `savedMeals`, `planStore`, `clientPlans`, live stores in `liveCollection`)
- `app/workouts/`, `app/exercises/`: saved-workout and exercise libraries · `app/assessment/`: check-in form, history and charts
- `app/components/`: shared modals and cards (`AddClientModal`, `AssignProgramModal`, `AnatomyGifPicker`, …)
- `lib/firebase/`: `config`, `auth`, `functions`, `storage` upload helpers · `lib/workoutLogSeed.ts`

## Conventions
- Auth (BSF-71, beshaped-coach-portal#37): `lib/auth/AuthProvider` + `AuthGuard` wrap every route except `/login`. Access needs the Auth
  custom claim `role` = `coach` | `admin` (`users.role` is not trusted). Pages call `useSignedInCoach()`.
- Every client query goes through `lib/coachScope.ts`: a coach sees `users` with `assignedCoachId == uid`,
  an admin sees all clients; child data (userPrograms, logs) is read only for that set, in chunks of 30
  for `in` queries. Until owner/coach security rules exist this is UI-only; don't read `users` unscoped.
- Programs created here are consumed by the mobile app and the webapp store; changing their shape is a
  cross-repo change (use /schema-change).
- Links between docs are id strings (beshaped-backend#29, #38): `userId` is the uid, `workoutLogs.programId` and
  `userPrograms.programId` the program's doc id. Only `users.availablePrograms` / `users.currentProgram` stay
  references. Never write a `DocumentReference` into a link field.
- Assigning a program (`lib/programAssignment.ts`) writes `users.availablePrograms` + `users.currentProgram`,
  creates that program's `userPrograms` doc if the client has none for it, and seeds a `to-be-completed`
  workoutLog per program day (`lib/workoutLogSeed.ts`). A program log's doc id is
  `workoutLogId()` = `{uid}_{programId}_r{round}_{phaseId}_w{week}d{day}` (the phase's `phaseId`, which must stay
  stable and never be reused), the same rule as the mobile app, so the
  app fills the seeded slot. Seeding and the program-edit sync (`workoutLogSync.ts`) only create missing days,
  refresh scheduled ones, keep logged sets on started ones and never touch completed or skipped logs
  (workoutLogs data contract). Saving an edit that removes days with started, completed or skipped logs asks first
  (`findLoggedClientsOnRemovedDays`). Logs use `timeStartedAt`/`timeCompletedAt`.
- `AddClientModal` creates the Auth user via `createAccountForClient` (`lib/firebase/auth.ts`): a throwaway
  Firebase app with in-memory persistence, so the coach stays signed in; the `users` doc is written as the coach,
  and the Auth user is deleted again if that write fails. It creates clients only (`role: "client"`); staff
  accounts are made with `set-role-claims.ts` in beshaped-backend (#42). Interim only: BSF-72 (beshaped-backend#36) moves client creation to a
  Cloud Function (Admin SDK). Don't reuse this pattern elsewhere.
- Choosing a client's coach (`lib/staff.ts`, `ChangeCoachModal`) is admin-only in the UI and writes `users.assignedCoachId` (a coach or
  admin uid, or null). App sign-ups start with null, so only admins see them until a coach is chosen.
- Removing a client goes through backend callables (`lib/clientRemoval.ts`), never browser deletes: Archive / Restore
  (`setClientArchived`, coach for own clients or admin) disables their Auth account and sets `users.archived`;
  Delete permanently (`deleteClient`, admin only, type-the-name confirm) erases the account, every doc with their
  `userId` and their Storage files. `fetchScopedClients` leaves archived clients out unless `includeArchived`.
- Nutrition (beshaped-backend rules + `docs/access-map.md`): `foodItems` (system foods from backend `seed:foods` or the
  admin-only "Load food list" button, `nutrition/lib/systemFoods.json` = a copy of the backend list; plus
  coach foods; archived, never deleted), `savedMeals`, `nutritionPlans` are shared staff libraries, editable by the
  author or an admin (`createdBy` uid + `createdByRole`). Assigning (`clientPlans.assignPlan`) writes the client's
  own copy to `userNutritionPlans` (names and macros resolved, no coach `notes`) and archives their active one in the
  same batch. Entry/option ids are the item/alternative ids and must stay stable: the app's ticks
  (`nutritionDayLogs.eaten`) point at them. Optional fields are omitted, not null.
- Assessments (`app/assessment/lib/store.ts`): one `assessments` doc per client per measuring day (`date`, YYYY-MM-DD).
  Unmeasured values are left out, never 0/null; the ranges in `LIMITS` are checked again in the backend rules, so change
  both. The doc id is made with the draft (saving twice = one record); a correction is refused if `updatedAt` moved.
  Photos are Storage paths under `progressPhotos/{uid}/assessments/{id}/`. Lean and fat mass are worked out, not stored.
- `createdBy` on programs/exercises is a literal (`"coach"` / `"admin"`), not a uid. On `workouts` it is the
  signed-in coach's uid, with `createdByRole` from the claim.
- Language: every text a coach sees comes from `lib/i18n/messages.ts` (`en` and `af`, same keys) via `useMessages()`;
  server components and page titles use `serverMessages()`. Muscle groups, muscles and equipment are stored in English
  and only translated when shown (`workouts.groups`, `muscles`, `equipment`); stand-ins for missing names go through `placeholders`.

## Don't
- Don't deploy or change Netlify settings without asking.
