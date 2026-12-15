"use client";

import { Search, AlertTriangle, UserPlus } from "lucide-react";
import Sidebar from "../components/Sidebar";
import PageHeader from "../components/PageHeader";
import ProgramCard, { ProgramData } from "../components/ProgramCard";
import ProgramsListSkeleton from "./components/ProgramsListSkeleton";
import AssignProgramModal from "../components/AssignProgramModal";
import { useEffect, useState, useMemo } from "react";
import { collection, getDocs, doc, deleteDoc, Timestamp, type DocumentData } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { requireServerResult } from "@/lib/firebase/serverResult";
import { useSignedInCoach } from "@/lib/auth/AuthProvider";
import { fetchScopedClients } from "@/lib/coachScope";
import Link from "next/link";
import { useRouter } from "next/navigation";

function formatDate(date: Timestamp): string {
  const d = date.toDate();
  const now = new Date();
  const diffDays = Math.floor((now.getTime() - d.getTime()) / (1000 * 60 * 60 * 24));

  if (diffDays === 0) return "today";
  if (diffDays === 1) return "yesterday";
  if (diffDays < 7) return `${diffDays} days ago`;
  if (diffDays < 30) return `${Math.floor(diffDays / 7)} week${diffDays >= 14 ? "s" : ""} ago`;
  return `${Math.floor(diffDays / 30)} month${diffDays >= 60 ? "s" : ""} ago`;
}

/** Program id of a `users.availablePrograms` / `users.currentProgram` entry (a reference; an id string on old docs). */
function programIdOf(value: unknown): string | null {
  if (typeof value === "string") return value || null;
  if (value && typeof value === "object" && "id" in value && typeof (value as { id: unknown }).id === "string") {
    return (value as { id: string }).id;
  }
  return null;
}

/** Program id -> how many of these clients have it (in `availablePrograms` or as `currentProgram`). */
function countClientsByProgram(clients: DocumentData[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const data of clients) {
    const ids = new Set<string>();
    for (const entry of Array.isArray(data.availablePrograms) ? data.availablePrograms : []) {
      const id = programIdOf(entry);
      if (id) ids.add(id);
    }
    const current = programIdOf(data.currentProgram);
    if (current) ids.add(current);
    for (const id of ids) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return counts;
}

export default function ProgramsPage() {
  const { uid, role } = useSignedInCoach();
  const [programs, setPrograms] = useState<ProgramData[]>([]);
  const [loading, setLoading] = useState(true);
  // A failed load shows an error with Retry, never placeholder programs.
  const [loadError, setLoadError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [searchQuery, setSearchQuery] = useState("");
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [programToDelete, setProgramToDelete] = useState<ProgramData | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [assignModalOpen, setAssignModalOpen] = useState(false);
  // const [viewMode, setViewMode] = useState<"library" | "builder">("library");

  // Fetch programs from Firebase
  useEffect(() => {
    const fetchPrograms = async () => {
      try {
        setLoading(true);
        setLoadError(false);
        const programsCollection = collection(db, "programs");
        // No `users` read here: `createdBy` is a literal ("coach" / "admin"), not a uid, so the old
        // all-users lookup only exposed every client's name to every coach.
        // Client counts come from this coach's own clients (every client for an admin), never a stored field.
        const [programsSnapshot, clientDocs] = await Promise.all([
          getDocs(programsCollection).then(requireServerResult),
          fetchScopedClients({ uid, role }),
        ]);
        const clientCounts = countClientsByProgram(clientDocs.map((d) => d.data()));
        
        const fetchedPrograms: ProgramData[] = programsSnapshot.docs.map((doc) => {
          const data = doc.data();
          return {
            id: doc.id,
            name: data.name || "Untitled Program",
            description: data.description,
            totalDuration: data.totalDuration || data.phases?.length * 4 || 8,
            phasesCount: data.phases?.length || 0,
            difficulty: data.difficulty || "intermediate",
            focusAreas: data.focusAreas || data.focus || [],
            isTemplate: data.isTemplate ?? true,
            activeClients: clientCounts.get(doc.id) ?? 0,
            clientAvatars: data.clientAvatars || [],
            updatedAt:
              data.updatedAt instanceof Timestamp
                ? `Updated ${formatDate(data.updatedAt)}`
                : undefined,
            createdBy: data.createdBy || undefined,
            accessType: data.accessType || "free",
            price: data.price ?? null,
          };
        });
        
        setPrograms(fetchedPrograms);
      } catch (error) {
        console.error("Error fetching programs:", error);
        setPrograms([]);
        setLoadError(true);
      } finally {
        setLoading(false);
      }
    };

    fetchPrograms();
  }, [reloadKey, uid, role]);

  // Filter programs based on search
  const filteredPrograms = useMemo(() => {
    if (!searchQuery.trim()) return programs;
    
    const query = searchQuery.toLowerCase();
    return programs.filter((program) => 
      program.name.toLowerCase().includes(query) ||
      program.focusAreas.some(f => f.toLowerCase().includes(query)) ||
      program.difficulty.toLowerCase().includes(query)
    );
  }, [programs, searchQuery]);

  const router = useRouter();

  const handleView = (id: string) => {
    router.push(`/programs/${id}`);
  };

  const handleEdit = (id: string) => {
    router.push(`/programs/${id}?mode=edit`);
  };

  const handleDelete = (id: string) => {
    const program = programs.find((p) => p.id === id);
    if (program) {
      setProgramToDelete(program);
      setDeleteModalOpen(true);
    }
  };

  const confirmDelete = async () => {
    if (!programToDelete) return;
    try {
      setDeleting(true);
      await deleteDoc(doc(db, "programs", programToDelete.id));
      setPrograms((prev) => prev.filter((p) => p.id !== programToDelete.id));
      setDeleteModalOpen(false);
      setProgramToDelete(null);
    } catch (error) {
      console.error("Error deleting program:", error);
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
          <PageHeader title="Programs" description="Your training templates and custom programs." />
          {/* Toolbar */}
          <div className=" bg-card p-2  shadow-sm border border-border mb-2 flex flex-col xl:flex-row gap-4 items-center justify-between">
            {/* Search & Filters Group */}
            <div className=" flex flex-1 flex-col md:flex-row gap-3 w-full xl:w-auto">
              {/* Search */}
              <div className="relative flex-1 min-w-[300px]">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-muted-foreground" />
                <input 
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-10 pr-4 py-2.5 bg-muted border-none rounded-lg text-sm text-foreground placeholder:text-muted-foreground focus:ring-2 focus:ring-ring focus:outline-none"
                  placeholder="Search programs..."
                />
              </div>
              
              {/* Filters */}
              {/* <div className="flex gap-2 overflow-x-auto pb-2 md:pb-0">
                <button className="flex items-center gap-2 px-3 py-2.5 bg-card border border-border rounded-lg text-sm font-medium text-muted-foreground hover:bg-accent whitespace-nowrap transition-colors">
                  Focus
                  <ChevronDown className="w-4 h-4" />
                </button>
                <button className="flex items-center gap-2 px-3 py-2.5 bg-card border border-border rounded-lg text-sm font-medium text-muted-foreground hover:bg-accent whitespace-nowrap transition-colors">
                  Duration
                  <ChevronDown className="w-4 h-4" />
                </button>
                <button className="flex items-center gap-2 px-3 py-2.5 bg-card border border-border rounded-lg text-sm font-medium text-muted-foreground hover:bg-accent whitespace-nowrap transition-colors">
                  Difficulty
                  <ChevronDown className="w-4 h-4" />
                </button>
              </div> */}
            </div>
            
            {/* Action Buttons */}
            <div className="flex gap-3 w-full md:w-auto">
              <button
                onClick={() => setAssignModalOpen(true)}
                className="flex items-center justify-center gap-2 bg-card hover:bg-accent border border-border text-card-foreground px-5 py-2.5 rounded-lg text-sm font-semibold shadow-sm transition-all"
              >
                <UserPlus className="w-4 h-4" />
                Assign program
              </button>
              <Link 
                href="/programs/builder"
                className="flex items-center justify-center gap-2 bg-action hover:bg-action-hover text-white px-5 py-2.5 rounded-lg text-sm font-medium shadow-sm transition-colors"
              >
                Create program
              </Link>
            </div>
          </div>

          {/* Programs Grid */}
          {loading ? (
            <div className="space-y-3">
              <p className="text-sm text-muted-foreground">Loading your programs…</p>
              <ProgramsListSkeleton />
            </div>
          ) : loadError ? (
            <div role="alert" className="rounded-xl border border-border bg-card p-8 text-center">
              <p className="text-sm font-medium text-card-foreground">Couldn&apos;t load your programs.</p>
              <p className="mt-1 text-sm text-muted-foreground">Check your connection and try again.</p>
              <button
                type="button"
                onClick={() => setReloadKey((k) => k + 1)}
                className="mt-4 h-9 px-4 rounded-lg bg-action text-white text-sm font-medium hover:bg-action-hover transition-colors"
              >
                Try again
              </button>
            </div>
          ) : filteredPrograms.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
              {filteredPrograms.map((program) => (
                <ProgramCard 
                  key={program.id}
                  program={program}
                  onView={handleView}
                  onEdit={handleEdit}
                  onDelete={handleDelete}
                />
              ))}
            </div>
          ) : (
            <div className="text-center py-12">
              <p className="text-muted-foreground mb-2">
                {searchQuery ? "No programs found matching your search" : "No programs yet"}
              </p>
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery("")}
                  className="text-primary hover:underline text-sm"
                >
                  Clear search
                </button>
              )}
            </div>
          )}

          {/* Load More */}
          {/* {filteredPrograms.length > 0 && (
            <div className="flex justify-center mt-10">
              <button className="text-muted-foreground hover:text-primary text-sm font-semibold transition-colors flex items-center gap-2">
                Load more programs
                <ChevronDown className="w-4 h-4" />
              </button>
            </div>
          )} */}
        </div>
      </main>

      {/* Delete Confirmation Modal */}
      {deleteModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          {/* Backdrop */}
          <div
            className="absolute inset-0 bg-black/50 backdrop-blur-sm"
            onClick={() => { if (!deleting) { setDeleteModalOpen(false); setProgramToDelete(null); } }}
          />
          {/* Modal */}
          <div className="relative bg-card rounded-2xl shadow-2xl border border-border p-6 w-full max-w-md mx-4 animate-in fade-in zoom-in-95 duration-200">
            <div className="flex items-center gap-3 mb-4">
              <div className="flex items-center justify-center w-10 h-10 rounded-full bg-red-100 dark:bg-red-900/30">
                <AlertTriangle className="w-5 h-5 text-red-600 dark:text-red-400" />
              </div>
              <h2 className="text-lg font-semibold text-card-foreground">Delete Program</h2>
            </div>
            <p className="text-sm text-muted-foreground mb-1">
              Are you sure you want to delete <span className="font-semibold text-card-foreground">{programToDelete?.name}</span>?
            </p>
            {(programToDelete?.activeClients ?? 0) > 0 && (
              <div className="mt-3 flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 p-3 dark:border-amber-700/50 dark:bg-amber-900/20">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                <p className="text-xs leading-relaxed text-amber-800 dark:text-amber-300">
                  {programToDelete?.activeClients === 1
                    ? "1 of your clients has"
                    : `${programToDelete?.activeClients} of your clients have`}{" "}
                  this program. It will disappear from their app. Remove it from {programToDelete?.activeClients === 1 ? "that client" : "those clients"} first, or assign them another program.
                </p>
              </div>
            )}
            <p className="mt-3 text-sm text-muted-foreground mb-6">
              This action cannot be undone.
            </p>
            <div className="flex gap-3 justify-end">
              <button
                onClick={() => { setDeleteModalOpen(false); setProgramToDelete(null); }}
                disabled={deleting}
                className="px-4 py-2 rounded-lg text-sm font-semibold bg-muted text-muted-foreground hover:bg-accent transition-colors disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                onClick={confirmDelete}
                disabled={deleting}
                className="px-4 py-2 rounded-lg text-sm font-semibold bg-red-600 text-white hover:bg-red-700 transition-colors disabled:opacity-50"
              >
                {deleting ? "Deleting…" : (programToDelete?.activeClients ?? 0) > 0 ? "Delete anyway" : "Delete"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Assign Program Modal */}
      <AssignProgramModal
        isOpen={assignModalOpen}
        onClose={() => setAssignModalOpen(false)}
        onAssigned={() => setReloadKey((k) => k + 1)}
      />
    </div>
  );
}
