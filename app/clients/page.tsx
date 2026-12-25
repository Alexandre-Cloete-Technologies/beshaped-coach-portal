"use client";

import { Search, Trash2, AlertTriangle, Archive, ArchiveRestore, UserCog } from "lucide-react";
import Sidebar from "../components/Sidebar";
import AddClientModal from "../components/AddClientModal";
import AssignProgramModal from "../components/AssignProgramModal";
import ChangeCoachModal from "../components/ChangeCoachModal";
import { FilterChips } from "../components/SearchBar";
import Link from "next/link";
import Image from "next/image";
import { useEffect, useMemo, useState } from "react";
import { getDoc } from "firebase/firestore";
import { useSignedInCoach } from "@/lib/auth/AuthProvider";
import { fetchScopedClients, getDocsWhereIn, isArchivedClient } from "@/lib/coachScope";
import { clientRemovalErrorMessage, deleteClientPermanently, setClientArchived } from "@/lib/clientRemoval";
import { coachIdOf, useStaff } from "@/lib/staff";
import { completedAt, formatLastWorkout } from "@/lib/clientActivity";
import { initialsOf } from "@/lib/initials";
import { useLocale, useMessages } from "@/lib/i18n/LocaleProvider";
import { profilePhotoUrl } from "@/lib/profilePhoto";
import { setClientProfilePhotoUrl } from "@/lib/clientProfilePhotoCache";

/** A client counts as quiet after this many days without a finished workout. */
const QUIET_AFTER_DAYS = 7;

type ActivityFilter = "all" | "active" | "quiet";

/** The program filter's values besides a program's own key. */
const ALL_PROGRAMS = "all";
const NO_PROGRAM = "none";

/** The same for the coach filter (admins). */
const ALL_COACHES = "all";
const NO_COACH = "none";

/** What the confirm dialog is about to do to a client. */
type RemovalAction = "archive" | "restore" | "delete";

/** Fields read from a `programs` document when resolving `currentProgram` */
type ProgramDoc = {
  name?: string;
  programName?: string;
};

type ClientListItem = {
  id: string;
  name: string;
  email: string;
  /** Firestore `profilePhoto` URL or `""` for generated avatar */
  photo: string;
  avatarGradient: string;
  currentProgram: string;
  /** Tells programs with the same name apart: the program's id, or its name in old data; null without a program. */
  programKey: string | null;
  coachId: string | null;
  /** Latest finished workout, from the client's workoutLogs. */
  lastWorkoutAt: Date | null;
  /** Can't sign in, and hidden from lists unless "Show archived" is on. */
  archived: boolean;
};

const TABLE_AVATAR_PX = 36;

/** A sentence with the client's name in bold where the text says `{name}`. */
function withName(text: string, name: string) {
  const [before, after = ""] = text.split("{name}");
  return (
    <>
      {before}
      <span className="font-semibold text-card-foreground">{name}</span>
      {after}
    </>
  );
}

function ClientsTableRowAvatar({
  name,
  photo,
  avatarGradient,
}: {
  name: string;
  photo: string;
  avatarGradient: string;
}) {
  const t = useMessages();
  // The URL that failed to load; a new photo URL gets a fresh attempt.
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const url = photo?.trim() ?? "";
  const show = url.length > 0 && failedUrl !== url;
  const initials = initialsOf(name);

  return (
    <div
      className={`w-9 h-9 rounded-full flex-shrink-0 overflow-hidden ${
        show
          ? "bg-muted"
          : `${avatarGradient} flex items-center justify-center`
      }`}
    >
      {show ? (
        <Image
          src={url}
          alt={t.common.profilePhoto(name)}
          width={TABLE_AVATAR_PX}
          height={TABLE_AVATAR_PX}
          className="h-full w-full object-cover"
          onError={() => setFailedUrl(url)}
          unoptimized
        />
      ) : (
        <span className="text-white text-xs font-semibold">{initials}</span>
      )}
    </div>
  );
}

export default function ClientsPage() {
  const { uid, role } = useSignedInCoach();
  const { locale } = useLocale();
  const t = useMessages();
  const copy = t.clientsPage;
  const [loadedClients, setClients] = useState<ClientListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [assignModalOpen, setAssignModalOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const [activity, setActivity] = useState<ActivityFilter>("all");
  const [programFilter, setProgramFilter] = useState(ALL_PROGRAMS);
  const [coachFilter, setCoachFilter] = useState(ALL_COACHES);
  const [changingCoach, setChangingCoach] = useState<{ id: string; name: string; coachId: string | null } | null>(null);
  // Admins only; null until loaded, or for a coach.
  const staff = useStaff();
  const [pending, setPending] = useState<{ action: RemovalAction; id: string; name: string } | null>(null);
  const [working, setWorking] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  // Permanent delete asks for the client's name to be typed, so a mis-click can't erase anyone.
  const [confirmText, setConfirmText] = useState("");

  // `loading` starts true for the first load; refreshes after an edit keep the list on screen instead of
  // flashing the spinner. State is only set in the promise's callbacks, never synchronously in the effect.
  const fetchUsers = () =>
    loadClientList()
      .then((fetchedUsers) => {
        for (const c of fetchedUsers) {
          if (c.photo) setClientProfilePhotoUrl(c.id, c.photo);
        }
        setClients(fetchedUsers);
        setError(false);
      })
      .catch((err) => {
        console.error("Error fetching users:", err);
        setError(true);
      })
      .finally(() => setLoading(false));

  const loadClientList = async (): Promise<ClientListItem[]> => {
    // Only this coach's clients (all clients for an admin), archived ones included for "Show archived"
    const clientDocs = await fetchScopedClients({ uid, role }, { includeArchived: true });
    // Latest finished workout per client (logs read only for this coach's clients, in chunks of 30)
    const logDocs = await getDocsWhereIn("workoutLogs", "userId", clientDocs.map((d) => d.id));
    const lastWorkout = new Map<string, Date>();
    for (const logDoc of logDocs) {
      const log = logDoc.data();
      if (log.status !== "completed" || typeof log.userId !== "string") continue;
      const at = completedAt(log);
      const prev = lastWorkout.get(log.userId);
      if (at && (!prev || at > prev)) lastWorkout.set(log.userId, at);
    }
    
    const fetchedUsers = await Promise.all(clientDocs.map(async (doc) => {
      const data = doc.data();
      
      // Generate avatar gradient based on user ID
      const gradients = [
        "bg-gradient-to-br from-rose-400 to-pink-600",
        "bg-gradient-to-br from-purple-400 to-purple-600",
        "bg-gradient-to-br from-emerald-400 to-teal-600",
        "bg-gradient-to-br from-amber-400 to-orange-600",
        "bg-gradient-to-br from-blue-400 to-indigo-600",
      ];
      const gradientIndex = doc.id.charCodeAt(0) % gradients.length;
      
      // Resolve current program name if it's a reference
      let programName = "No Program";
      let programKey: string | null = null;
      if (data.currentProgram) {
        if (typeof data.currentProgram === 'string') {
          programName = data.currentProgram;
          programKey = programName === "No Program" ? null : `name:${programName}`;
        } else if (typeof data.currentProgram === 'object' && data.currentProgram.path) {
          // It's a reference; one to a deleted program counts as no program
          try {
            const programDoc = await getDoc(data.currentProgram);
            if (programDoc.exists()) {
              programKey = programDoc.id;
              const programData = programDoc.data() as ProgramDoc;
              programName = programData.name || programData.programName || "Unknown Program";
            }
          } catch (err) {
            console.error("Error fetching program name:", err);
            programName = "Unknown Program";
            programKey = data.currentProgram.id;
          }
        }
      }

      return {
        id: doc.id,
        name: data.displayName || data.username || "Unknown User",
        email: data.email || "No email",
        photo: profilePhotoUrl(data.profilePhoto),
        avatarGradient: gradients[gradientIndex],
        currentProgram: programName,
        programKey,
        coachId: coachIdOf(data.assignedCoachId),
        lastWorkoutAt: lastWorkout.get(doc.id) ?? null,
        archived: isArchivedClient(data),
      } satisfies ClientListItem;
    }));
    return fetchedUsers;
  };

  useEffect(() => {
    fetchUsers();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- refetch only when the signed-in coach changes
  }, [uid, role]);

  // Stand-ins for missing values ("No Program", "No email") are translated here, so switching language needs no reload.
  const clients = useMemo(
    () =>
      loadedClients.map((c) => ({
        ...c,
        name: t.placeholders[c.name] ?? c.name,
        email: t.placeholders[c.email] ?? c.email,
        currentProgram: t.placeholders[c.currentProgram] ?? c.currentProgram,
      })),
    [loadedClients, t]
  );

  const archivedCount = clients.filter((c) => c.archived).length;
  const activeCount = clients.length - archivedCount;

  // Fixed for the visit, so "N days ago" and the quiet marker don't shift while the coach reads the page.
  const [now] = useState(() => new Date());
  const isQuiet = (client: ClientListItem) =>
    client.lastWorkoutAt === null || now.getTime() - client.lastWorkoutAt.getTime() >= QUIET_AFTER_DAYS * 86_400_000;
  const matchesActivity = (client: ClientListItem, filter: ActivityFilter) =>
    filter === "all" || isQuiet(client) === (filter === "quiet");

  const listed = clients.filter((c) => showArchived || !c.archived);
  const programOptions = [...new Map(listed.flatMap((c) => (c.programKey ? [[c.programKey, c.currentProgram] as const] : [])))].sort(
    (a, b) => a[1].localeCompare(b[1])
  );
  // The chosen program can leave the list (its last client moved or was archived): show everyone again.
  const program =
    programFilter === NO_PROGRAM || programOptions.some(([key]) => key === programFilter) ? programFilter : ALL_PROGRAMS;
  // An id that isn't a coach's (a removed account, old data) counts as no coach: nobody but an admin sees that client.
  const coachOf = (client: ClientListItem) => staff?.find((s) => s.id === client.coachId) ?? null;
  const matchesCoach = (client: ClientListItem) =>
    !staff || coachFilter === ALL_COACHES || (coachOf(client)?.id ?? NO_COACH) === coachFilter;
  const inProgram = listed.filter(
    (c) =>
      matchesCoach(c) &&
      (program === ALL_PROGRAMS || (program === NO_PROGRAM ? c.programKey === null : c.programKey === program))
  );
  const activityOptions = (
    [
      ["all", t.dashboard.filterAll],
      ["active", t.dashboard.filterActive],
      ["quiet", t.dashboard.filterQuiet(QUIET_AFTER_DAYS)],
    ] as const
  ).map(([value, label]) => ({ value, label, count: inProgram.filter((c) => matchesActivity(c, value)).length }));

  const filteredClients = inProgram.filter((client) => {
    if (!matchesActivity(client, activity)) return false;
    const query = searchQuery.trim().toLowerCase();
    return [client.name, client.email, client.currentProgram].some((text) => text.toLowerCase().includes(query));
  });
  const isFiltered = searchQuery.trim() !== "" || activity !== "all" || program !== ALL_PROGRAMS || (staff !== null && coachFilter !== ALL_COACHES);

  const openAction = (e: React.MouseEvent, action: RemovalAction, client: { id: string; name: string }) => {
    e.preventDefault();
    e.stopPropagation();
    setPending({ action, id: client.id, name: client.name });
    setActionError(null);
    setConfirmText("");
  };

  const closeAction = () => {
    if (working) return;
    setPending(null);
    setActionError(null);
  };

  const confirmAction = async () => {
    if (!pending) return;
    try {
      setWorking(true);
      setActionError(null);
      if (pending.action === "delete") {
        await deleteClientPermanently(pending.id);
        setClients((prev) => prev.filter((c) => c.id !== pending.id));
      } else {
        const archived = pending.action === "archive";
        await setClientArchived(pending.id, archived);
        setClients((prev) =>
          prev.map((c) => (c.id === pending.id ? { ...c, archived } : c))
        );
      }
      setPending(null);
    } catch (err) {
      console.error(`Client ${pending.action} failed for ${pending.id}:`, err);
      setActionError(clientRemovalErrorMessage(err, copy.removalErrors));
    } finally {
      setWorking(false);
    }
  };

  const nameConfirmed = pending != null && confirmText.trim() === pending.name.trim();

  return (
    <div className="min-h-screen bg-background">
      {/* Sidebar */}
      <Sidebar />

      {/* Main Content */}
      <main className="lg:ml-[220px] min-h-screen">
        <div className="p-4 sm:p-6 lg:p-8">
          {/* Header */}
          <div className="mb-6">
            <div className="flex items-start justify-between mb-4">
              <div>
                <h1 className="text-3xl font-semibold tracking-tight text-foreground">{copy.title}</h1>
                <p className="mt-1.5 text-muted-foreground">
                  {loading ? copy.subtitle : copy.count(activeCount)}
                </p>
              </div>
            </div>

            {/* Search and Actions Bar */}
            <div className="flex flex-wrap items-center gap-3">
              {/* Search Input */}
              <div className="relative min-w-[240px] flex-1">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                <input
                  type="text"
                  placeholder={copy.searchPlaceholder}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full h-10 pl-10 pr-3 rounded-lg border border-border bg-card text-sm text-card-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring focus:border-transparent transition-all"
                />
              </div>

              {archivedCount > 0 && (
                <label className="flex cursor-pointer select-none items-center gap-2 whitespace-nowrap text-sm text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={showArchived}
                    onChange={(e) => setShowArchived(e.target.checked)}
                    className="h-4 w-4 rounded border-border accent-action"
                  />
                  {copy.showArchived(archivedCount)}
                </label>
              )}

              <button
                onClick={() => setAssignModalOpen(true)}
                className="h-10 px-4 rounded-lg border border-border bg-card text-card-foreground text-sm font-medium flex items-center gap-2 hover:bg-accent transition-colors shadow-sm"
              >
                {t.common.assignProgram}
              </button>

              {/* Add New Client Button */}
              <button 
                onClick={() => setIsModalOpen(true)}
                className="h-10 px-4 rounded-lg bg-action text-white text-sm font-medium flex items-center gap-2 hover:bg-action-hover transition-colors shadow-sm"
              >
                {t.common.addClient}
              </button>
            </div>

            {!loading && !error && listed.length > 0 && (
              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-3">
                <FilterChips filters={activityOptions} filter={activity} onFilterChange={setActivity} />
                <select
                  aria-label={copy.programFilter}
                  value={program}
                  onChange={(e) => setProgramFilter(e.target.value)}
                  className="h-8 max-w-full rounded-lg border border-border bg-card px-2 text-xs font-medium text-card-foreground focus:outline-none focus:ring-2 focus:ring-ring sm:max-w-64"
                >
                  <option value={ALL_PROGRAMS}>{copy.allPrograms}</option>
                  <option value={NO_PROGRAM}>{t.dashboard.filterNoProgram}</option>
                  {programOptions.map(([key, name]) => (
                    <option key={key} value={key}>
                      {name}
                    </option>
                  ))}
                </select>
                {staff && (
                  <select
                    aria-label={copy.coachFilter}
                    value={coachFilter}
                    onChange={(e) => setCoachFilter(e.target.value)}
                    className="h-8 max-w-full rounded-lg border border-border bg-card px-2 text-xs font-medium text-card-foreground focus:outline-none focus:ring-2 focus:ring-ring sm:max-w-64"
                  >
                    <option value={ALL_COACHES}>{copy.allCoaches}</option>
                    <option value={NO_COACH}>{t.changeCoach.noCoach}</option>
                    {staff.map((member) => (
                      <option key={member.id} value={member.id}>
                        {t.placeholders[member.name] ?? member.name}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            )}
          </div>

          {/* Table */}
          <div className="bg-card rounded-xl border border-border shadow-sm overflow-x-auto">
            <table className="w-full min-w-[640px]">
              <thead>
                <tr className="border-b border-border bg-muted/30">
                  <th className="text-left py-3 px-4 text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                    {copy.client}
                  </th>
                  <th className="text-left py-3 px-4 text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                    {copy.currentProgram}
                  </th>
                  {staff && (
                    <th className="text-left py-3 px-4 text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                      {t.coach}
                    </th>
                  )}
                  <th className="text-left py-3 px-4 text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                    {t.common.lastWorkout}
                  </th>
                  <th className="text-right py-3 px-4 text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                    {t.common.actions}
                  </th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={staff ? 5 : 4} className="py-8 text-center text-sm text-muted-foreground">
                      {t.common.loadingClients}
                    </td>
                  </tr>
                ) : error ? (
                  <tr>
                    <td colSpan={staff ? 5 : 4} className="py-8 text-center text-sm text-red-500">
                      {copy.loadFailed}
                    </td>
                  </tr>
                ) : filteredClients.length === 0 ? (
                  <tr>
                    <td colSpan={staff ? 5 : 4} className="py-8 text-center text-sm text-muted-foreground">
                      {isFiltered
                        ? copy.noMatch
                        : archivedCount > 0
                          ? copy.noActive
                          : t.common.noClientsYet}
                    </td>
                  </tr>
                ) : (
                  filteredClients.map((client, index) => {
                  return (
                    <tr
                      key={client.id}
                      className={`border-b border-border last:border-0 hover:bg-muted/20 transition-colors cursor-pointer ${
                        index % 2 === 0 ? '' : 'bg-muted/5'
                      }`}
                    >
                      {/* Client Name */}
                      <td className="py-3 px-4">
                        <Link href={`/clients/${client.id}`} className="flex items-center gap-2.5">
                          <ClientsTableRowAvatar
                            name={client.name}
                            photo={client.photo}
                            avatarGradient={client.avatarGradient}
                          />
                          <div>
                            <p className="flex items-center gap-2 text-sm font-medium text-card-foreground">
                              {client.name}
                              {client.archived && (
                                <span className="rounded-md bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
                                  {t.clientDetail.archived}
                                </span>
                              )}
                            </p>
                            <p className="text-xs text-muted-foreground">
                              {client.email}
                            </p>
                          </div>
                        </Link>
                      </td>

                      {/* Current program */}
                      <td className="py-3 px-4">
                        <Link href={`/clients/${client.id}`} className="block text-sm text-card-foreground">
                          {client.currentProgram}
                        </Link>
                      </td>

                      {/* Coach (admins) */}
                      {staff && (
                        <td className="py-3 px-4">
                          <Link
                            href={`/clients/${client.id}`}
                            title={coachOf(client)?.email}
                            className={`block text-sm ${coachOf(client) ? "text-card-foreground" : "font-medium text-amber-600 dark:text-amber-400"}`}
                          >
                            {coachOf(client) ? (t.placeholders[coachOf(client)!.name] ?? coachOf(client)!.name) : t.changeCoach.noCoach}
                          </Link>
                        </td>
                      )}

                      {/* Last workout (amber after a quiet week) */}
                      <td className="py-3 px-4">
                        <Link href={`/clients/${client.id}`} className="flex items-center gap-2 text-sm text-card-foreground">
                          <span
                            aria-hidden
                            className={`h-1.5 w-1.5 rounded-full ${
                              isQuiet(client) ? "bg-amber-500" : "bg-emerald-500"
                            }`}
                          />
                          {formatLastWorkout(client.lastWorkoutAt, t.clientDetail, locale, now)}
                        </Link>
                      </td>

                      {/* Actions */}
                      <td className="py-3 px-4 text-right">
                        <div className="flex items-center justify-end gap-1">
                          {staff && (
                            <button
                              onClick={() => setChangingCoach({ id: client.id, name: client.name, coachId: client.coachId })}
                              className="p-2 rounded-lg text-muted-foreground hover:bg-accent hover:text-accent-foreground transition-colors"
                              title={t.changeCoach.change}
                              aria-label={t.changeCoach.title(client.name)}
                            >
                              <UserCog className="w-4 h-4" />
                            </button>
                          )}
                          {client.archived ? (
                            <button
                              onClick={(e) => openAction(e, "restore", client)}
                              className="p-2 rounded-lg text-muted-foreground hover:bg-accent hover:text-accent-foreground transition-colors"
                              title={copy.restoreTitle}
                              aria-label={copy.restoreLabel(client.name)}
                            >
                              <ArchiveRestore className="w-4 h-4" />
                            </button>
                          ) : (
                            <button
                              onClick={(e) => openAction(e, "archive", client)}
                              className="p-2 rounded-lg text-muted-foreground hover:bg-accent hover:text-accent-foreground transition-colors"
                              title={copy.archiveTitle}
                              aria-label={copy.archiveLabel(client.name)}
                            >
                              <Archive className="w-4 h-4" />
                            </button>
                          )}
                          {role === "admin" && (
                            <button
                              onClick={(e) => openAction(e, "delete", client)}
                              className="p-2 rounded-lg text-muted-foreground hover:bg-red-50 hover:text-red-500 dark:hover:bg-red-900/20 transition-colors"
                              title={copy.deletePermanently}
                              aria-label={copy.deletePermanentlyLabel(client.name)}
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                }))
                }
              </tbody>
            </table>
          </div>

        </div>
      </main>

      {/* Add Client Modal */}
      <AddClientModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        onClientAdded={() => {
          fetchUsers(); // Refresh the client list
        }}
      />

      <AssignProgramModal
        isOpen={assignModalOpen}
        onClose={() => setAssignModalOpen(false)}
        onAssigned={() => {
          fetchUsers(); // Refresh client program data after assignment
        }}
      />

      {changingCoach && staff && (
        <ChangeCoachModal
          client={changingCoach}
          staff={staff}
          onClose={() => setChangingCoach(null)}
          onChanged={(coachId) => setClients((prev) => prev.map((c) => (c.id === changingCoach.id ? { ...c, coachId } : c)))}
        />
      )}

      {/* Archive / restore / delete confirmation */}
      {pending && (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={closeAction} />
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="client-action-title"
            onKeyDown={(e) => {
              if (e.key === "Escape") closeAction();
            }}
            className="relative bg-card rounded-2xl shadow-2xl border border-border p-6 w-full max-w-md mx-4 animate-in fade-in zoom-in-95 duration-200"
          >
            <div className="flex items-center gap-3 mb-4">
              <div
                className={`flex items-center justify-center w-10 h-10 rounded-full ${
                  pending.action === "delete" ? "bg-red-100 dark:bg-red-900/30" : "bg-muted"
                }`}
              >
                {pending.action === "delete" ? (
                  <AlertTriangle className="w-5 h-5 text-red-600 dark:text-red-400" />
                ) : pending.action === "archive" ? (
                  <Archive className="w-5 h-5 text-muted-foreground" />
                ) : (
                  <ArchiveRestore className="w-5 h-5 text-muted-foreground" />
                )}
              </div>
              <h2 id="client-action-title" className="text-lg font-semibold text-card-foreground">
                {pending.action === "delete"
                  ? copy.deleteTitle
                  : pending.action === "archive"
                    ? copy.archiveTitle
                    : copy.restoreTitle}
              </h2>
            </div>

            {pending.action === "archive" && (
              <div className="text-sm text-muted-foreground space-y-2 mb-6">
                <p>{withName(copy.archiveBody, pending.name)}</p>
                <p>{copy.archiveKept}</p>
              </div>
            )}
            {pending.action === "restore" && (
              <p className="text-sm text-muted-foreground mb-6">{withName(copy.restoreBody, pending.name)}</p>
            )}
            {pending.action === "delete" && (
              <div className="text-sm text-muted-foreground space-y-3 mb-6">
                <p>
                  {withName(copy.deleteBody, pending.name)}{" "}
                  <span className="font-semibold text-card-foreground">{t.common.cannotUndo}</span>
                </p>
                <p>{copy.deleteArchiveInstead}</p>
                <label className="block">
                  <span className="block mb-1">{copy.typeName}</span>
                  <input
                    type="text"
                    value={confirmText}
                    onChange={(e) => setConfirmText(e.target.value)}
                    placeholder={pending.name}
                    disabled={working}
                    autoFocus
                    className="w-full h-10 px-3 rounded-lg border border-border bg-background text-sm text-card-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                  />
                </label>
              </div>
            )}

            {actionError && (
              <p role="alert" className="text-sm text-red-600 dark:text-red-400 mb-4">
                {actionError}
              </p>
            )}

            <div className="flex gap-3 justify-end">
              <button
                onClick={closeAction}
                disabled={working}
                autoFocus={pending.action !== "delete"}
                className="px-4 py-2 rounded-lg text-sm font-semibold bg-muted text-muted-foreground hover:bg-accent transition-colors disabled:opacity-50"
              >
                {t.common.cancel}
              </button>
              <button
                onClick={confirmAction}
                disabled={working || (pending.action === "delete" && !nameConfirmed)}
                className={`px-4 py-2 rounded-lg text-sm font-semibold text-white transition-colors disabled:opacity-50 ${
                  pending.action === "delete"
                    ? "bg-red-600 hover:bg-red-700"
                    : "bg-action hover:bg-action-hover"
                }`}
              >
                {pending.action === "delete"
                  ? working ? t.common.deleting : copy.deletePermanently
                  : pending.action === "archive"
                    ? working ? copy.archiving : copy.archive
                    : working ? copy.restoring : copy.restore}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
