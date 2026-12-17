"use client";

import { X, Users, BookOpen, AlertTriangle } from "lucide-react";
import { useState, useEffect } from "react";
import { collection, getDocs, doc, updateDoc, arrayUnion } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useSignedInCoach } from "@/lib/auth/AuthProvider";
import { fetchScopedClients } from "@/lib/coachScope";
import { assignProgramToClient } from "@/lib/programAssignment";

import { useToast } from "@/lib/toast";
import { useMessages } from "@/lib/i18n/LocaleProvider";
interface AssignProgramModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAssigned?: () => void;
}

interface UserOption {
  id: string;
  name: string;
  currentProgram?: string;
}

interface ProgramOption {
  id: string;
  name: string;
}

export default function AssignProgramModal({ isOpen, onClose, onAssigned }: AssignProgramModalProps) {
  const toast = useToast();
  const t = useMessages();
  const copy = t.assignProgram;
  const shown = (name?: string) => (name ? t.placeholders[name] ?? name : "");
  const { uid, role } = useSignedInCoach();
  const [loading, setLoading] = useState(false);
  const [users, setUsers] = useState<UserOption[]>([]);
  const [programs, setPrograms] = useState<ProgramOption[]>([]);
  const [loadingData, setLoadingData] = useState(true);

  const [selectedUserId, setSelectedUserId] = useState("");
  const [selectedProgramId, setSelectedProgramId] = useState("");

  // Fetch users and programs when modal opens
  useEffect(() => {
    const fetchData = async () => {
      if (!isOpen) return;

      try {
        setLoadingData(true);
        // Only this coach's clients (all clients for an admin)
        const [clientDocs, programsSnapshot] = await Promise.all([
          fetchScopedClients({ uid, role }),
          getDocs(collection(db, "programs")),
        ]);

        // Build a program name lookup from fetched programs
        const programNameMap: Record<string, string> = {};
        programsSnapshot.docs.forEach((d) => {
          programNameMap[d.id] = d.data().name || "Unnamed Program";
        });

        const fetchedUsers: UserOption[] = clientDocs.map((d) => {
          const data = d.data();
          let currentProgram: string | undefined;

          if (data.currentProgram) {
            if (typeof data.currentProgram === "string" && data.currentProgram !== "No Program") {
              // Legacy string value
              currentProgram = data.currentProgram;
            } else if (data.currentProgram?.id) {
              // Firestore DocumentReference — resolve name from programs
              currentProgram = programNameMap[data.currentProgram.id] || data.currentProgram.id;
            }
          }

          return {
            id: d.id,
            name: data.displayName || data.username || data.email || "Unnamed client",
            currentProgram,
          };
        });

        const fetchedPrograms: ProgramOption[] = programsSnapshot.docs.map((d) => ({
          id: d.id,
          name: d.data().name || "Unnamed Program",
        }));

        setUsers(fetchedUsers);
        setPrograms(fetchedPrograms);
      } catch (error) {
        console.error("Error fetching data:", error);
      } finally {
        setLoadingData(false);
      }
    };

    fetchData();
  }, [isOpen, uid, role]);

  // Derive warning for the selected user
  const selectedUser = users.find((u) => u.id === selectedUserId);
  const hasExistingProgram = !!selectedUser?.currentProgram;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedUserId || !selectedProgramId) return;

    const selectedProgram = programs.find((p) => p.id === selectedProgramId);
    if (!selectedProgram) return;

    try {
      setLoading(true);
      const userRef = doc(db, "users", selectedUserId);
      const programRef = doc(db, "programs", selectedProgramId);
      await updateDoc(userRef, {
        currentProgram: programRef,
        availablePrograms: arrayUnion(programRef),
      });

      // The program's userPrograms doc if missing, and a scheduled workoutLog per program day the client has no
      // log for. Re-assigning the same program keeps the client's logs and only adds missing days.
      await assignProgramToClient(selectedUserId, selectedProgramId, selectedProgram.name);

      // Reset selections
      setSelectedUserId("");
      setSelectedProgramId("");

      if (onAssigned) {
        onAssigned();
      }

      onClose();
    } catch (error) {
      console.error("Error assigning program:", error);
      toast.error(copy.failed);
    } finally {
      setLoading(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
      <div className="bg-card rounded-2xl shadow-2xl w-full max-w-md overflow-hidden border border-border">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-border">
          <div>
            <h2 className="text-lg font-semibold text-card-foreground">{t.common.assignProgram}</h2>
            <p className="text-xs text-muted-foreground mt-0.5">{copy.subtitle}</p>
          </div>
          <button
            onClick={onClose}
            aria-label={t.common.close}
            className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-accent transition-colors"
          >
            <X className="w-4 h-4 text-muted-foreground" />
          </button>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} className="px-6 py-6">
          <div className="space-y-5">
            {/* Client select */}
            <div>
              <label className="flex items-center gap-2 text-xs font-medium text-card-foreground mb-2">
                <Users className="w-3.5 h-3.5 text-muted-foreground" />
                {copy.client}
              </label>
              <select
                value={selectedUserId}
                onChange={(e) => setSelectedUserId(e.target.value)}
                disabled={loadingData}
                className="w-full h-11 px-3 rounded-lg border border-border bg-card text-sm text-card-foreground focus:outline-none focus:ring-2 focus:ring-ring transition-all appearance-none"
              >
                <option value="">{loadingData ? t.common.loadingClients : copy.chooseClient}</option>
                {users.map((user) => (
                  <option key={user.id} value={user.id}>
                    {shown(user.name)}
                  </option>
                ))}
              </select>

              {/* Warning if the client already has a program */}
              {hasExistingProgram && (
                <div className="flex items-start gap-2.5 mt-3 p-3 rounded-lg bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-700/50">
                  <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 mt-0.5 shrink-0" />
                  <p className="text-xs text-amber-800 dark:text-amber-300 leading-relaxed">
                    <span className="font-semibold">{shown(selectedUser?.name)}</span>
                    {copy.hasProgramMiddle}
                    <span className="font-semibold">{shown(selectedUser?.currentProgram)}</span>
                    {copy.hasProgramAfter}
                  </p>
                </div>
              )}
            </div>

            {/* Program Select */}
            <div>
              <label className="flex items-center gap-2 text-xs font-medium text-card-foreground mb-2">
                <BookOpen className="w-3.5 h-3.5 text-muted-foreground" />
                {copy.program}
              </label>
              <select
                value={selectedProgramId}
                onChange={(e) => setSelectedProgramId(e.target.value)}
                disabled={loadingData}
                className="w-full h-11 px-3 rounded-lg border border-border bg-card text-sm text-card-foreground focus:outline-none focus:ring-2 focus:ring-ring transition-all appearance-none"
              >
                <option value="">{loadingData ? copy.loadingPrograms : copy.chooseProgram}</option>
                {programs.map((program) => (
                  <option key={program.id} value={program.id}>
                    {shown(program.name)}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </form>

        {/* Footer */}
        <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-border bg-muted/20">
          <button
            type="button"
            onClick={onClose}
            className="whitespace-nowrap h-10 px-4 rounded-lg border border-border bg-card text-xs text-card-foreground font-medium hover:bg-accent transition-colors"
          >
            {t.common.cancel}
          </button>
          <button
            onClick={handleSubmit}
            disabled={loading || !selectedUserId || !selectedProgramId}
            className="whitespace-nowrap h-10 px-5 rounded-lg bg-action text-white text-xs font-medium hover:bg-action-hover transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {loading ? copy.assigning : t.common.assignProgram}
          </button>
        </div>
      </div>
    </div>
  );
}
