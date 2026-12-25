"use client";

import { Suspense, useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useParams, useRouter, useSearchParams } from "next/navigation";
import { collection, doc, getDoc, getDocs, query, where, type DocumentData, type DocumentReference } from "firebase/firestore";
import { Loader2, Mail, Phone, UserX } from "lucide-react";
import { db } from "@/lib/firebase";
import { useSignedInCoach } from "@/lib/auth/AuthProvider";
import { isArchivedClient, isClientInScope } from "@/lib/coachScope";
import { profilePhotoUrl } from "@/lib/profilePhoto";
import { getClientProfilePhotoUrl, setClientProfilePhotoUrl } from "@/lib/clientProfilePhotoCache";
import { initialsOf } from "@/lib/initials";
import { coachIdOf } from "@/lib/staff";
import { useMessages } from "@/lib/i18n/LocaleProvider";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import Sidebar from "../../components/Sidebar";
import Breadcrumbs from "../../components/Breadcrumbs";
import { Badge } from "./components/Panel";
import Overview from "./Overview";
import WorkoutHistory from "./WorkoutHistory";
import Progress from "./Progress";
import ClientPrograms from "./ClientPrograms";
import Nutrition from "./Nutrition";
import { useAssessments, useBodyWeightLogs, useClientWorkoutLogs, toDate } from "./lib/clientLogs";
import { useClientFormats } from "./lib/formats";

const TABS = ["overview", "workout-history", "progress", "programs", "nutrition"] as const;
export type ClientTab = (typeof TABS)[number];

/** What the page knows about the client from their `users` doc. */
export interface ClientProfile {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  photoUrl: string;
  memberSince: Date | null;
  goals: string | null;
  /** Archived by `setClientArchived`: sign-in is off and the client is hidden from lists. */
  archived: boolean;
  /** The uid of the client's coach (`users.assignedCoachId`). */
  coachId: string | null;
  /** The program doc id behind `users.currentProgram` (a reference), or null. */
  currentProgramId: string | null;
  currentProgramName: string | null;
  /** The program the client sees as theirs in the app, which isn't always `currentProgram` (see resolveActiveProgram). */
  activeProgram: ActiveProgram | null;
}

/**
 * How the app picked the client's program: `current` = the coach's current program; `listed` = no usable current
 * program, so the first one on their list; `free` = nothing assigned, so the first free program.
 */
export interface ActiveProgram {
  id: string;
  name: string;
  source: "current" | "listed" | "free";
}

/** A program id from an id string or a DocumentReference (the app's `programIdOf`). */
function programIdOf(item: unknown): string | null {
  if (typeof item === "string") return item.trim() || null;
  const id = (item as { id?: unknown } | null)?.id;
  return typeof id === "string" && id ? id : null;
}

/**
 * The program the app shows as the client's, by the app's rule (`resolveActiveProgramId` in beshaped-app's
 * lib/active-program-progress.ts): `currentProgram` when it is on their `availablePrograms` list, else the first program
 * on that list, else the first free program.
 */
async function resolveActiveProgram(data: DocumentData): Promise<ActiveProgram | null> {
  const listed = (Array.isArray(data.availablePrograms) ? data.availablePrograms : [])
    .map(programIdOf)
    .filter((id: string | null): id is string => Boolean(id));
  const current = programIdOf(data.currentProgram);
  let id: string | null = null;
  let source: ActiveProgram["source"] = "current";
  let name: string | null = null;
  if (current && listed.includes(current)) id = current;
  else if (listed.length) [id, source] = [listed[0], "listed"];
  else {
    const free = await getDocs(query(collection(db, "programs"), where("accessType", "==", "free")));
    const first = free.docs[0];
    if (!first) return null;
    [id, source, name] = [first.id, "free", first.data().name ?? null];
  }
  if (name == null) {
    const program = (await getDoc(doc(db, "programs", id))).data();
    if (!program) return null;
    name = program.name || program.programName || null;
  }
  return { id, name: name || "Program", source };
}

type Load = { status: "loading" } | { status: "missing" } | { status: "error" } | { status: "ready"; client: ClientProfile };

async function loadClient(clientId: string, scope: Parameters<typeof isClientInScope>[0]): Promise<Load> {
  const snap = await getDoc(doc(db, "users", clientId));
  // Another coach's client looks the same as a missing one; the tabs only mount for a client in scope.
  if (!snap.exists() || !isClientInScope(scope, snap.data())) return { status: "missing" };
  const data = snap.data();

  let currentProgramId: string | null = null;
  let currentProgramName: string | null = null;
  const current = data.currentProgram as DocumentReference | string | undefined | null;
  if (current && typeof current === "object" && "id" in current) {
    currentProgramId = current.id;
    try {
      const programSnap = await getDoc(current);
      const program = programSnap.data() as { name?: string; programName?: string } | undefined;
      currentProgramName = program?.name || program?.programName || null;
    } catch (error) {
      console.error("Error loading the current program:", error);
    }
  } else if (typeof current === "string" && current.trim() && current !== "No Program") {
    // Legacy: a program name stored as text, with no doc behind it.
    currentProgramName = current.trim();
  }

  let activeProgram: ActiveProgram | null = null;
  try {
    activeProgram = await resolveActiveProgram(data);
  } catch (error) {
    console.error("Error working out the client's program in the app:", error);
  }

  const photoUrl = profilePhotoUrl(data.profilePhoto);
  if (photoUrl) setClientProfilePhotoUrl(snap.id, photoUrl);
  const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

  return {
    status: "ready",
    client: {
      id: snap.id,
      name: text(data.displayName) || text(data.username) || text(data.email) || "Client",
      email: text(data.email),
      phone: text(data.phoneNumber),
      photoUrl,
      memberSince: toDate(data.createdAt),
      goals: data.goals == null || data.goals === "" ? null : String(data.goals),
      archived: isArchivedClient(data),
      coachId: coachIdOf(data.assignedCoachId),
      currentProgramId,
      currentProgramName,
      activeProgram,
    },
  };
}

export default function ClientDetailPage() {
  return (
    <div className="min-h-dvh bg-background">
      <Sidebar />
      <main className="lg:ml-[220px] min-h-dvh">
        <div className="w-full p-8">
          <Suspense fallback={null}>
            <ClientDetail />
          </Suspense>
        </div>
      </main>
    </div>
  );
}

function ClientDetail() {
  const { uid, role } = useSignedInCoach();
  const params = useParams();
  const clientId = params?.id as string;
  const t = useMessages();
  const copy = t.clientDetail;
  const [reloadKey, setReloadKey] = useState(0);
  // A result counts only for the client (and retry) it was loaded for, so another id shows loading straight away.
  const key = `${clientId}:${uid}:${reloadKey}`;
  const [result, setResult] = useState<{ key: string; load: Load } | null>(null);
  const load: Load = result?.key === key ? result.load : { status: "loading" };

  useEffect(() => {
    let cancelled = false;
    loadClient(clientId, { uid, role })
      .then((loaded) => !cancelled && setResult({ key, load: loaded }))
      .catch((error) => {
        console.error("Error loading client:", error);
        if (!cancelled) setResult({ key, load: { status: "error" } });
      });
    return () => {
      cancelled = true;
    };
  }, [clientId, uid, role, key]);

  if (load.status === "loading") {
    const cachedPhoto = getClientProfilePhotoUrl(clientId);
    return (
      <>
        <Breadcrumbs items={[{ label: t.nav.clients, href: "/clients" }, { label: copy.loadingClient }]} />
        <div className="flex items-center gap-4">
          {cachedPhoto ? (
            <Avatar name="" photoUrl={cachedPhoto} />
          ) : (
            <div className="h-14 w-14 animate-pulse rounded-full bg-muted" />
          )}
          <div className="space-y-2">
            <div className="h-7 w-48 animate-pulse rounded-md bg-muted" />
            <div className="h-4 w-72 animate-pulse rounded-md bg-muted" />
          </div>
        </div>
        <p className="mt-16 flex items-center justify-center gap-2 text-sm text-muted-foreground" role="status">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
          {copy.loadingClient}
        </p>
      </>
    );
  }

  if (load.status !== "ready") {
    const missing = load.status === "missing";
    return (
      <>
        <Breadcrumbs items={[{ label: t.nav.clients, href: "/clients" }, { label: missing ? copy.notFoundTitle : copy.loadFailedTitle }]} />
        <div className="mx-auto mt-16 flex max-w-md flex-col items-center rounded-xl border border-border bg-card px-6 py-10 text-center shadow-sm">
          <UserX className="h-8 w-8 text-muted-foreground" aria-hidden />
          <h1 className="mt-3 text-lg font-semibold text-foreground">{missing ? copy.notFoundTitle : copy.loadFailedTitle}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{missing ? copy.notFoundHint : copy.loadFailedHint}</p>
          <div className="mt-5 flex gap-2">
            {!missing && (
              <button type="button" className={buttonVariants({ variant: "outline" })} onClick={() => setReloadKey((k) => k + 1)}>
                {copy.retry}
              </button>
            )}
            <Link href="/clients" className={buttonVariants()}>
              {copy.backToClients}
            </Link>
          </div>
        </div>
      </>
    );
  }

  return <ClientWorkspace client={load.client} />;
}

function Avatar({ name, photoUrl }: { name: string; photoUrl: string }) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  if (photoUrl && failedUrl !== photoUrl) {
    return (
      <Image
        src={photoUrl}
        alt=""
        width={56}
        height={56}
        unoptimized
        onError={() => setFailedUrl(photoUrl)}
        className="h-14 w-14 shrink-0 rounded-full bg-muted object-cover"
      />
    );
  }
  return (
    <div
      className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-beshaped-green/10 text-lg font-semibold text-beshaped-dark-green dark:text-beshaped-green"
      aria-hidden
    >
      {initialsOf(name)}
    </div>
  );
}

/** The loaded client: header, tabs, and the tab panels. Owns the logs the tabs share, loaded once. */
function ClientWorkspace({ client }: { client: ClientProfile }) {
  const t = useMessages();
  const copy = t.clientDetail;
  const f = useClientFormats();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const workoutLogs = useClientWorkoutLogs(client.id);
  const weights = useBodyWeightLogs(client.id);
  const assessments = useAssessments(client.id);
  const [profile, setProfile] = useState(client);

  // After the coach changes the client's programs, work out again which one the app shows them.
  const refreshActiveProgram = () => {
    getDoc(doc(db, "users", client.id))
      .then((snap) => resolveActiveProgram(snap.data() ?? {}))
      .then((activeProgram) => setProfile((p) => ({ ...p, activeProgram })))
      .catch((error) => console.error("Error working out the client's program in the app:", error));
  };

  // The open tab lives in the URL (?tab=), so a refresh, the back button and a shared link all keep it.
  const tabParam = searchParams.get("tab");
  const activeTab: ClientTab = TABS.includes(tabParam as ClientTab) ? (tabParam as ClientTab) : "overview";
  const selectTab = (tab: ClientTab) => {
    router.replace(tab === "overview" ? pathname : `${pathname}?tab=${tab}`, { scroll: false });
  };

  // Heavy tabs stay mounted once opened, so switching back doesn't load them again.
  const [visited, setVisited] = useState<Set<ClientTab>>(() => new Set([activeTab]));
  if (!visited.has(activeTab)) setVisited(new Set(visited).add(activeTab));

  useEffect(() => {
    document.title = `${profile.name} · ${t.nav.clients} · BeShaped ${t.coachPortal}`;
  }, [profile.name, t.nav.clients, t.coachPortal]);

  const tabLabels: Record<ClientTab, string> = {
    overview: copy.tabs.overview,
    "workout-history": copy.tabs.workoutHistory,
    progress: copy.tabs.progress,
    programs: copy.tabs.programs,
    nutrition: copy.tabs.nutrition,
  };

  const panel = (tab: ClientTab, node: React.ReactNode) =>
    visited.has(tab) && (
      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} hidden={activeTab !== tab}>
        {node}
      </div>
    );

  return (
    <>
      <Breadcrumbs items={[{ label: t.nav.clients, href: "/clients" }, { label: profile.name }]} />

      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div className="flex min-w-0 items-center gap-4">
          <Avatar name={profile.name} photoUrl={profile.photoUrl} />
          <div className="min-w-0">
            <div className="flex items-center gap-3">
              <h1 className="truncate text-3xl font-semibold tracking-tight text-foreground">{profile.name}</h1>
              {profile.archived && (
                <span title={copy.archivedHint} className="shrink-0">
                  <Badge>{copy.archived}</Badge>
                </span>
              )}
            </div>
            <p className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
              {profile.email && (
                <a href={`mailto:${profile.email}`} className="inline-flex items-center gap-1.5 hover:text-foreground">
                  <Mail className="h-3.5 w-3.5" aria-hidden />
                  {profile.email}
                </a>
              )}
              {profile.phone && (
                <a href={`tel:${profile.phone}`} className="inline-flex items-center gap-1.5 hover:text-foreground">
                  <Phone className="h-3.5 w-3.5" aria-hidden />
                  {profile.phone}
                </a>
              )}
              {profile.memberSince && <span>{copy.clientSince(f.monthYear(profile.memberSince))}</span>}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 gap-2">
          <button type="button" className={buttonVariants({ variant: "outline" })} onClick={() => selectTab("programs")}>
            {copy.assignProgram}
          </button>
          <button type="button" className={buttonVariants({ variant: "outline" })} onClick={() => selectTab("nutrition")}>
            {copy.nutritionPlan}
          </button>
        </div>
      </div>

      <div role="tablist" aria-label={copy.sectionsLabel} className="mb-6 mt-6 flex gap-6 overflow-x-auto overflow-y-hidden border-b border-border">
        {TABS.map((tab) => {
          const active = tab === activeTab;
          return (
            <button
              key={tab}
              id={`tab-${tab}`}
              role="tab"
              type="button"
              aria-selected={active}
              aria-controls={`panel-${tab}`}
              onClick={() => selectTab(tab)}
              className={cn(
                "-mb-px whitespace-nowrap border-b-2 pb-2.5 pt-1 text-sm font-medium transition-colors",
                active
                  ? "border-beshaped-dark-green text-foreground"
                  : "border-transparent text-muted-foreground hover:border-border hover:text-foreground"
              )}
            >
              {tabLabels[tab]}
            </button>
          );
        })}
      </div>

      {panel(
        "overview",
        <Overview client={profile} workoutLogs={workoutLogs} weights={weights} assessments={assessments} onSelectTab={selectTab} onCoachChange={(coachId) => setProfile((p) => ({ ...p, coachId }))} />
      )}
      {panel("workout-history", <WorkoutHistory workoutLogs={workoutLogs} />)}
      {panel(
        "progress",
        <Progress
          clientId={profile.id}
          archived={profile.archived}
          workoutLogs={workoutLogs}
          weights={weights}
          assessments={assessments}
        />
      )}
      {panel(
        "programs",
        <ClientPrograms
          client={profile}
          workoutLogs={workoutLogs}
          onCurrentProgramChange={(id, name) => {
            setProfile((p) => ({ ...p, currentProgramId: id, currentProgramName: name }));
            workoutLogs.reload();
            refreshActiveProgram();
          }}
          onProgramsChange={refreshActiveProgram}
        />
      )}
      {panel("nutrition", <Nutrition clientId={profile.id} clientName={profile.name} />)}
    </>
  );
}
