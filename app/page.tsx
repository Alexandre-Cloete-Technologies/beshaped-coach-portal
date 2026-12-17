"use client";

import { Button } from "@/components/ui/button";
import Sidebar from "./components/Sidebar";
import PageHeader from "./components/PageHeader";
import SearchBar from "./components/SearchBar";
import ClientCard, { ClientData } from "./components/ClientCard";
import AddClientModal from "./components/AddClientModal";
import AssignProgramModal from "./components/AssignProgramModal";
import { useEffect, useState, useMemo } from "react";
import {
  collection,
  getDocs,
  getDoc,
  query,
  where,
  Timestamp,
  type DocumentData,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useSignedInCoach } from "@/lib/auth/AuthProvider";
import { fetchScopedClients, fetchUserProgramsForClients, getDocsWhereIn } from "@/lib/coachScope";
import { summarizeClientActivity } from "@/lib/clientActivity";
import { profilePhotoUrl } from "@/lib/profilePhoto";
import { useMessages } from "@/lib/i18n/LocaleProvider";
import {
  getClientProfilePhotoUrl,
  setClientProfilePhotoUrl,
} from "@/lib/clientProfilePhotoCache";

function toDateValue(value: unknown): Date {
  if (value == null) return new Date(0);
  if (value instanceof Date) return value;
  if (value instanceof Timestamp) return value.toDate();
  if (typeof value === "string" || typeof value === "number") {
    return new Date(value);
  }
  if (
    typeof value === "object" &&
    "toDate" in value &&
    typeof (value as { toDate: () => Date }).toDate === "function"
  ) {
    return (value as { toDate: () => Date }).toDate();
  }
  return new Date(0);
}

function parseLogWeight(d: DocumentData): number | null {
  const w = d.weight;
  if (w === undefined || w === null) return null;
  return typeof w === "number" ? w : Number(w) || null;
}

/** When a weigh-in was for: the app's `dateOfBodyWeightRecord`, else when it was saved. */
const weighInDate = (d: DocumentData) => toDateValue(d.dateOfBodyWeightRecord ?? d.createdAt);

/** Latest body weight from `bodyWeightLogs` (by weigh-in date), with change vs previous log. */
async function fetchLatestBodyweight(userId: string) {
  const snapshot = await getDocs(
    query(collection(db, "bodyWeightLogs"), where("userId", "==", userId))
  );
  if (snapshot.empty) {
    return { weight: null as number | null, weightUnit: "kg", weightChange: null as number | null };
  }

  const logs = snapshot.docs.map((d) => d.data());
  logs.sort((a, b) => weighInDate(b).getTime() - weighInDate(a).getTime());

  const latestLog = logs[0];
  const weight = parseLogWeight(latestLog);
  const weightUnit =
    typeof latestLog.weightUnit === "string" ? latestLog.weightUnit : "kg";

  if (logs.length < 2) {
    return { weight, weightUnit, weightChange: null as number | null };
  }
  const previousLog = logs[1];
  const previousWeight = parseLogWeight(previousLog);
  if (weight === null || previousWeight === null) {
    return { weight, weightUnit, weightChange: null as number | null };
  }
  return {
    weight,
    weightUnit,
    weightChange: Number((weight - previousWeight).toFixed(1)) as number,
  };
}

/** Fields read from `programs` docs when resolving a `currentProgram` reference */
type ProgramDoc = {
  name?: string;
  programName?: string;
};

type ClientFilter = "all" | "active" | "quiet" | "no-program";

/** A client counts as quiet after this many days without a finished workout (or with none yet). */
const QUIET_AFTER_DAYS = 7;

function matchesFilter(client: ClientData, filter: ClientFilter, now: number): boolean {
  if (filter === "all") return true;
  if (filter === "no-program") return client.activity.totalInProgram === 0;
  const last = client.activity.lastWorkoutAt;
  const recent = last !== null && now - last.getTime() < QUIET_AFTER_DAYS * 86_400_000;
  return filter === "active" ? recent : !recent;
}

export default function Home() {
  const { uid, role } = useSignedInCoach();
  const t = useMessages();
  const copy = t.dashboard;
  const [loadedClients, setClients] = useState<ClientData[]>([]);
  const [loading, setLoading] = useState(true);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [assignModalOpen, setAssignModalOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [filter, setFilter] = useState<ClientFilter>("all");
  // Fixed for the visit, so the filters don't shift while the coach reads the page.
  const [now] = useState(() => Date.now());
  // Bumped to load again (after an add, save or delete); the load lives in the effect below.
  const [reloadKey, setReloadKey] = useState(0);

  // Loads this coach's clients (all for an admin). `loading` only gates the first-load placeholder; a reload keeps the cards visible.
  useEffect(() => {
    let cancelled = false;
    const fetchUsers = async () => {
        try {
          // Only this coach's clients (all clients for an admin), and only their userPrograms
          const clientDocs = await fetchScopedClients({ uid, role });
          const clientIds = clientDocs.map((d) => d.id);
          // Real activity comes from the clients' workoutLogs (in chunks of 30 ids, scoped to this coach's clients).
          const [userProgramDocs, workoutLogDocs] = await Promise.all([
            fetchUserProgramsForClients(clientIds),
            getDocsWhereIn("workoutLogs", "userId", clientIds),
          ]);

          // `${userId}:${programId}` -> workout days in that program, from the client's userPrograms doc
          const workoutsInProgram = new Map<string, number>();
          for (const upDoc of userProgramDocs) {
            const upData = upDoc.data();
            if (typeof upData.userId === "string" && typeof upData.programId === "string") {
              workoutsInProgram.set(`${upData.userId}:${upData.programId}`, Number(upData.totalWorkoutsInProgram) || 0);
            }
          }

          const logsByClient = new Map<string, DocumentData[]>();
          for (const logDoc of workoutLogDocs) {
            const log = logDoc.data();
            if (typeof log.userId !== "string") continue;
            const list = logsByClient.get(log.userId) ?? [];
            list.push(log);
            logsByClient.set(log.userId, list);
          }
        
          const fetchedUsers: ClientData[] = await Promise.all(
            clientDocs.map(async (doc) => {
              const data = doc.data();
            
              let weight: number | null = null;
              let weightChange: number | null = null;
              let weightUnit = "kg";
              try {
                const bw = await fetchLatestBodyweight(doc.id);
                weight = bw.weight;
                weightUnit = bw.weightUnit;
                weightChange = bw.weightChange;
              } catch (err) {
                console.error("Error fetching weight logs for user", doc.id, err);
              }

              // Generate avatar gradient based on user ID
              const gradients = [
                "bg-gradient-to-br from-blue-500 to-indigo-600",
                "bg-gradient-to-br from-rose-400 to-pink-600",
                "bg-gradient-to-br from-amber-400 to-orange-600",
                "bg-gradient-to-br from-emerald-400 to-teal-600",
                "bg-gradient-to-br from-violet-400 to-purple-600",
                "bg-gradient-to-br from-slate-400 to-slate-600",
              ];
              const gradientIndex = doc.id.charCodeAt(0) % gradients.length;
            
              // Fetch program name if currentProgram is a reference
              let programName = "No Program";
              if (data.currentProgram) {
                try {
                  // Check if it's a DocumentReference
                  if (data.currentProgram.path) {
                    // It's a reference, fetch the document
                    const programDoc = await getDoc(data.currentProgram);
                    if (programDoc.exists()) {
                      const programData = programDoc.data() as ProgramDoc;
                      programName = programData.name || programData.programName || "Unknown Program";
                    }
                  } else if (typeof data.currentProgram === 'string') {
                    // It's already a string
                    programName = data.currentProgram;
                  }
                } catch (err) {
                  console.error("Error fetching program for user", doc.id, err);
                  programName = "Unknown Program";
                }
              }
            
              // users.currentProgram is a programs reference (an id string on old docs)
              const currentProgramId: string | null =
                data.currentProgram?.path && typeof data.currentProgram.id === "string"
                  ? data.currentProgram.id
                  : typeof data.currentProgram === "string"
                    ? data.currentProgram
                    : null;
              const activity = summarizeClientActivity(
                logsByClient.get(doc.id) ?? [],
                currentProgramId,
                currentProgramId ? workoutsInProgram.get(`${doc.id}:${currentProgramId}`) ?? 0 : 0
              );

              const firestorePhoto = profilePhotoUrl(data.profilePhoto);
              const cachedPhoto = getClientProfilePhotoUrl(doc.id) ?? "";
              const photo = firestorePhoto || cachedPhoto;
            
              // Transform Firebase user to ClientData format
              return {
                id: doc.id,
                name: data.displayName || data.username || "Unknown User",
                photo,
                avatarGradient: gradients[gradientIndex],
                currentProgram: programName,
                activity,
                weight: weight,
                weightUnit: weightUnit,
                weightChange: weightChange,
                goals: data.goals || "",
              };
            })
          );

          if (cancelled) return;
          for (const c of fetchedUsers) {
            if (c.photo) setClientProfilePhotoUrl(c.id, c.photo);
          }
          setClients(fetchedUsers);
        } catch (err) {
          console.error("Error fetching users:", err);
          if (!cancelled) setClients([]);
        } finally {
          if (!cancelled) setLoading(false);
        }
      };
    void fetchUsers();
    return () => {
      cancelled = true;
    };
  }, [uid, role, reloadKey]);

  // Stand-ins for missing names ("No Program", "Unknown User") are translated here, so switching language needs no reload.
  const clients = useMemo(
    () =>
      loadedClients.map((c) => ({
        ...c,
        name: t.placeholders[c.name] ?? c.name,
        currentProgram: t.placeholders[c.currentProgram] ?? c.currentProgram,
      })),
    [loadedClients, t]
  );

  /** Only the first load shows a full grid skeleton; refetches keep existing cards (and browser-cached avatars) visible. */
  const showInitialLoadPlaceholder = loading && clients.length === 0;

  const filterOptions = useMemo(
    () =>
      (
        [
          { value: "all", label: copy.filterAll },
          { value: "active", label: copy.filterActive },
          { value: "quiet", label: copy.filterQuiet(QUIET_AFTER_DAYS) },
          { value: "no-program", label: copy.filterNoProgram },
        ] as const
      ).map((option) => ({
        ...option,
        count: clients.filter((client) => matchesFilter(client, option.value, now)).length,
      })),
    [clients, now, copy]
  );

  // Clients matching the search (name, program or goals) and the chosen filter
  const filteredClients = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return clients.filter((client) => {
      if (!matchesFilter(client, filter, now)) return false;
      if (!query) return true;
      return [client.name, client.currentProgram, client.goals ?? ""].some((text) =>
        text.toLowerCase().includes(query)
      );
    });
  }, [clients, searchQuery, filter, now]);

  const isFiltered = searchQuery.trim() !== "" || filter !== "all";

  return (
    <div className="min-h-screen bg-background">
      {/* Sidebar */}
      <Sidebar />

      {/* Main Content */}
      <main className="lg:ml-[220px] min-h-screen">
        <div className="p-4 sm:p-6 lg:p-8">
          <PageHeader
            title={copy.title}
            description={copy.subtitle}
            actions={
              <>
                <Button variant="outline" onClick={() => setAssignModalOpen(true)}>
                  {t.common.assignProgram}
                </Button>
                <Button onClick={() => setIsModalOpen(true)}>{t.common.addClient}</Button>
              </>
            }
          />

          {/* Search Bar */}
          <div className="mb-8">
            <SearchBar
              value={searchQuery}
              onChange={setSearchQuery}
              placeholder={copy.searchPlaceholder}
              filters={filterOptions}
              filter={filter}
              onFilterChange={setFilter}
            />
          </div>

          {/* Client Cards Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6 mb-6">
            {showInitialLoadPlaceholder ? (
              <div className="col-span-full text-center py-12 text-muted-foreground">
                {t.common.loadingClients}
              </div>
            ) : filteredClients.length > 0 ? (
              <>
                {filteredClients.map((client) => (
                  <ClientCard key={client.id} client={client} />
                ))}
              </>
            ) : (
              <div className="col-span-full text-center py-12">
                <p className="text-muted-foreground mb-2">
                  {isFiltered ? copy.noMatch : t.common.noClientsYet}
                </p>
                {isFiltered && (
                  <button
                    onClick={() => {
                      setSearchQuery("");
                      setFilter("all");
                    }}
                    className="text-primary hover:underline text-sm"
                  >
                    {copy.showAll}
                  </button>
                )}
              </div>
            )}
          </div>

        </div>
      </main>

      {/* Add Client Modal */}
      <AddClientModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        onClientAdded={() => {
          setReloadKey((k) => k + 1); // Refresh the client list
        }}
      />

      <AssignProgramModal
        isOpen={assignModalOpen}
        onClose={() => setAssignModalOpen(false)}
        onAssigned={() => {
          setReloadKey((k) => k + 1); // Refresh client program data after assignment
        }}
      />
    </div>
  );
}
