"use client";

import { Search, Trash2, AlertTriangle } from "lucide-react";
import Sidebar from "../components/Sidebar";
import AddClientModal from "../components/AddClientModal";
import AssignProgramModal from "../components/AssignProgramModal";
import Link from "next/link";
import Image from "next/image";
import { useEffect, useMemo, useState } from "react";
import { collection, getDocs, getDoc, doc, deleteDoc, query, where } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useSignedInCoach } from "@/lib/auth/AuthProvider";
import { fetchScopedClients, getDocsWhereIn } from "@/lib/coachScope";
import { completedAt, formatLastWorkout } from "@/lib/clientActivity";
import { initialsOf } from "@/lib/initials";
import { useLocale, useMessages } from "@/lib/i18n/LocaleProvider";
import { profilePhotoUrl } from "@/lib/profilePhoto";
import { setClientProfilePhotoUrl } from "@/lib/clientProfilePhotoCache";



/** A client counts as quiet after this many days without a finished workout. */
const QUIET_AFTER_DAYS = 7;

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
  /** Latest finished workout, from the client's workoutLogs. */
  lastWorkoutAt: Date | null;
};

const TABLE_AVATAR_PX = 36;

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

// const engagementConfig = {
//   "Very High": { dots: 3, color: "bg-emerald-500" },
//   High: { dots: 3, color: "bg-emerald-500" },
//   Medium: { dots: 2, color: "bg-amber-500" },
//   Low: { dots: 1, color: "bg-red-500" },
// };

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
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [clientToDelete, setClientToDelete] = useState<{ id: string; name: string } | null>(null);
  const [deleting, setDeleting] = useState(false);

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
    // Only this coach's clients (all clients for an admin)
    const clientDocs = await fetchScopedClients({ uid, role });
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
      if (data.currentProgram) {
        if (typeof data.currentProgram === 'string') {
          programName = data.currentProgram;
        } else if (typeof data.currentProgram === 'object' && data.currentProgram.path) {
          // It's a reference
          try {
            const programDoc = await getDoc(data.currentProgram);
            if (programDoc.exists()) {
              const programData = programDoc.data() as ProgramDoc;
              programName = programData.name || programData.programName || "Unknown Program";
            }
          } catch (err) {
            console.error("Error fetching program name:", err);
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
        lastWorkoutAt: lastWorkout.get(doc.id) ?? null,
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

  const filteredClients = clients.filter(client => {
    const query = searchQuery.trim().toLowerCase();
    return [client.name, client.email, client.currentProgram].some((text) => text.toLowerCase().includes(query));
  });

  // Fixed for the visit, so "N days ago" and the quiet marker don't shift while the coach reads the page.
  const [now] = useState(() => new Date());

  const handleDeleteClick = (e: React.MouseEvent, client: { id: string; name: string }) => {
    e.preventDefault();
    e.stopPropagation();
    setClientToDelete(client);
    setDeleteModalOpen(true);
  };

  const confirmDelete = async () => {
    if (!clientToDelete) return;
    try {
      setDeleting(true);
      const userRef = doc(db, "users", clientToDelete.id);

      // Delete userPrograms entries for this user
      const userProgramsQuery = query(
        collection(db, "userPrograms"),
        where("userId", "==", clientToDelete.id)
      );
      const userProgramsSnapshot = await getDocs(userProgramsQuery);
      await Promise.all(userProgramsSnapshot.docs.map((d) => deleteDoc(d.ref)));

      // Delete the user document
      await deleteDoc(userRef);
      setClients((prev) => prev.filter((c) => c.id !== clientToDelete.id));
      setDeleteModalOpen(false);
      setClientToDelete(null);
    } catch (err) {
      console.error("Error deleting client:", err);
    } finally {
      setDeleting(false);
    }
  };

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
                  {loading ? copy.subtitle : copy.count(clients.length)}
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

              {/* Filter Button */}
              {/* <button className="h-10 px-4 rounded-lg border border-border bg-card flex items-center gap-2 text-sm font-medium text-card-foreground hover:bg-accent transition-colors">
                <SlidersHorizontal className="w-4 h-4" />
                Filter
              </button> */}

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
                    <td colSpan={4} className="py-8 text-center text-sm text-muted-foreground">
                      {t.common.loadingClients}
                    </td>
                  </tr>
                ) : error ? (
                  <tr>
                    <td colSpan={4} className="py-8 text-center text-sm text-red-500">
                      {copy.loadFailed}
                    </td>
                  </tr>
                ) : filteredClients.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-8 text-center text-sm text-muted-foreground">
                      {searchQuery.trim() ? copy.noMatch : t.common.noClientsYet}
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
                            <p className="text-sm font-medium text-card-foreground">
                              {client.name}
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

                      {/* Last workout (amber after a quiet week) */}
                      <td className="py-3 px-4">
                        <Link href={`/clients/${client.id}`} className="flex items-center gap-2 text-sm text-card-foreground">
                          <span
                            aria-hidden
                            className={`h-1.5 w-1.5 rounded-full ${
                              client.lastWorkoutAt === null || now.getTime() - client.lastWorkoutAt.getTime() >= QUIET_AFTER_DAYS * 86_400_000 ? "bg-amber-500" : "bg-emerald-500"
                            }`}
                          />
                          {formatLastWorkout(client.lastWorkoutAt, t.clientDetail, locale, now)}
                        </Link>
                      </td>

                      {/* Actions */}
                      <td className="py-3 px-4 text-right">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            onClick={(e) => handleDeleteClick(e, { id: client.id, name: client.name })}
                            className="p-2 rounded-lg text-muted-foreground hover:bg-red-50 hover:text-red-500 dark:hover:bg-red-900/20 transition-colors"
                            title={t.common.delete}
                            aria-label={t.common.deleteLabel(client.name)}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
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

      {/* Delete Confirmation Modal */}
      {deleteModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          <div
            className="absolute inset-0 bg-black/50 backdrop-blur-sm"
            onClick={() => { if (!deleting) { setDeleteModalOpen(false); setClientToDelete(null); } }}
          />
          <div className="relative bg-card rounded-2xl shadow-2xl border border-border p-6 w-full max-w-md mx-4 animate-in fade-in zoom-in-95 duration-200">
            <div className="flex items-center gap-3 mb-4">
              <div className="flex items-center justify-center w-10 h-10 rounded-full bg-red-100 dark:bg-red-900/30">
                <AlertTriangle className="w-5 h-5 text-red-600 dark:text-red-400" />
              </div>
              <h2 className="text-lg font-bold text-card-foreground">{copy.deleteTitle}</h2>
            </div>
            <p className="text-sm text-muted-foreground mb-1">
              {t.common.deleteConfirmBefore}
              <span className="font-semibold text-card-foreground">{clientToDelete?.name}</span>
              {t.common.deleteConfirmAfter}
            </p>
            <p className="text-sm text-muted-foreground mb-6">
              {t.common.cannotUndo}
            </p>
            <div className="flex gap-3 justify-end">
              <button
                onClick={() => { setDeleteModalOpen(false); setClientToDelete(null); }}
                disabled={deleting}
                className="px-4 py-2 rounded-lg text-sm font-semibold bg-muted text-muted-foreground hover:bg-accent transition-colors disabled:opacity-50"
              >
                {t.common.cancel}
              </button>
              <button
                onClick={confirmDelete}
                disabled={deleting}
                className="px-4 py-2 rounded-lg text-sm font-semibold bg-red-600 text-white hover:bg-red-700 transition-colors disabled:opacity-50"
              >
                {deleting ? t.common.deleting : t.common.delete}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
