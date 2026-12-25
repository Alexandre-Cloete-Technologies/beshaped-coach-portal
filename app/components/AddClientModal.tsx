"use client";

import { X, Eye, EyeOff } from "lucide-react";
import { useState, useEffect, useRef } from "react";
import { collection, setDoc, Timestamp, getDocs, doc, query, where } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { createAccountForClient } from "@/lib/firebase/auth";
import { useSignedInCoach } from "@/lib/auth/AuthProvider";
import { assignProgramToClient } from "@/lib/programAssignment";

import { useToast } from "@/lib/toast";
import { useMessages } from "@/lib/i18n/LocaleProvider";
interface AddClientModalProps {
  isOpen: boolean;
  onClose: () => void;
  onClientAdded?: () => void;
}

export default function AddClientModal({ isOpen, onClose, onClientAdded }: AddClientModalProps) {
  const toast = useToast();
  const t = useMessages();
  const copy = t.addClient;
  const [loading, setLoading] = useState(false);
  const submittingRef = useRef(false);
  const [showPassword, setShowPassword] = useState(false);
  const [programs, setPrograms] = useState<{id: string; name: string}[]>([]);
  const [loadingPrograms, setLoadingPrograms] = useState(true);
  const { uid: coachUid, role: coachRole } = useSignedInCoach();
  // Admin only: staff accounts a new client can be assigned to. A coach always assigns to themselves.
  const [coaches, setCoaches] = useState<{ id: string; name: string; email: string; isAdmin: boolean }[]>([]);

  const [formData, setFormData] = useState({
    username: "",
    email: "",
    password: "",
    phoneNumber: "",
    currentProgram: "",
    assignedCoach: "",
    goals: "",
  });

  // Prefetch programs on mount so the dropdown label is stable when the modal opens
  useEffect(() => {
    let cancelled = false;

    const fetchPrograms = async () => {
      try {
        const programsSnapshot = await getDocs(collection(db, "programs"));
        if (cancelled) return;
        setPrograms(
          programsSnapshot.docs.map((d) => ({
            id: d.id,
            name: d.data().name || "Unnamed Program",
          }))
        );
      } catch (error) {
        console.error("Error fetching programs:", error);
        if (!cancelled) setPrograms([]);
      } finally {
        if (!cancelled) setLoadingPrograms(false);
      }
    };

    const fetchCoaches = async () => {
      if (coachRole !== "admin") return;
      try {
        const staffSnapshot = await getDocs(
          query(collection(db, "users"), where("role", "in", ["coach", "admin"]))
        );
        if (cancelled) return;
        setCoaches(
          staffSnapshot.docs.map((d) => {
            const data = d.data();
            const name = data.displayName || data.username || data.email || "Unnamed coach";
            return { id: d.id, name, email: data.email || "", isAdmin: data.role === "admin" };
          })
        );
      } catch (error) {
        console.error("Error fetching coaches:", error);
      }
    };

    fetchPrograms();
    fetchCoaches();
    return () => {
      cancelled = true;
    };
  }, [coachRole, coachUid]);

  /** Role and email too: staff names in `users` aren't reliable (e.g. a coach named "Admin"). */
  const coachLabel = (coach: (typeof coaches)[number]) => {
    const details = [coach.isAdmin ? t.admin : t.coach, coach.id === coachUid ? copy.you : null].filter(Boolean).join(", ");
    const email = coach.email && coach.email !== coach.name ? ` · ${coach.email}` : "";
    return `${t.placeholders[coach.name] ?? coach.name} (${details})${email}`;
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setFormData(prev => ({ ...prev, [name]: value }));
  };



  const resetForm = () => {
    setFormData({
      username: "",
      email: "",
      password: "",
      phoneNumber: "",
      currentProgram: "",
      assignedCoach: "",
      goals: "",
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    // A second submit before the first re-render would create the account twice and break the first one.
    if (submittingRef.current) return;
    submittingRef.current = true;
    setLoading(true);

    try {
      // Create the Auth account without signing the coach out (interim until BSF-72), then write
      // the users doc as the coach. If that write fails, the new Auth account is rolled back.
      const uid = await createAccountForClient(
        formData.email,
        formData.password,
        formData.username,
        (newUid) => setDoc(doc(db, "users", newUid), {
          displayName: formData.username,
          email: formData.email,
          phoneNumber: formData.phoneNumber,
          username: formData.username,
          profilePhoto: "",
          // Always a client. Staff accounts are made with set-role-claims.ts in beshaped-backend.
          role: "client",
          // BSF-71 scoping: the coach's uid (string). Defaults to whoever is adding the client.
          assignedCoachId: formData.assignedCoach || coachUid,
          goals: formData.goals,
          onboardingCompleted: false,
          createdAt: Timestamp.now(),
          lastActive: Timestamp.now(),
          settings: {
            weightUnit: "kg",
            notifications: true,
            theme: "light",
            restTimerEnabled: true,
            soundEffects: true,
          },
          stats: {
            totalWorkouts: 0,
            currentStreak: 0,
            longestStreak: 0,
          },
          currentProgram: formData.currentProgram ? doc(db, "programs", formData.currentProgram) : null,
          availablePrograms: formData.currentProgram
            ? [doc(db, "programs", formData.currentProgram)]
            : [],
        })
      );
      // If a program was selected: its userPrograms doc and a scheduled workoutLog per program day
      if (formData.currentProgram) {
        const selectedProgramObj = programs.find((p) => p.id === formData.currentProgram);
        try {
          await assignProgramToClient(uid, formData.currentProgram, selectedProgramObj?.name);
        } catch (error) {
          // The client exists by now, so "try again" would only hit "email already in use".
          console.error("Error assigning the new client's program:", error);
          toast.error(copy.addedWithoutProgram);
        }
      }

      // Reset form
      setFormData({
        username: "",
        email: "",
        password: "",
        phoneNumber: "",
        currentProgram: "",
        assignedCoach: "",
        goals: "",
      });

      // Notify parent component
      if (onClientAdded) {
        onClientAdded();
      }

      onClose();
    } catch (error) {
      console.error("Error adding client:", error);
      toast.error(copy.errors[(error as { code?: string })?.code ?? ""] ?? copy.failed);
    } finally {
      submittingRef.current = false;
      setLoading(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
      <div className="bg-card rounded-2xl shadow-2xl flex max-h-full w-full max-w-3xl flex-col overflow-hidden border border-border">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-border">
          <div>
            <h2 className="text-lg font-semibold text-card-foreground">{copy.title}</h2>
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
        <form onSubmit={handleSubmit} className="min-h-0 overflow-y-auto px-6 py-6">
          <div className="grid grid-cols-1 gap-x-5 gap-y-5 sm:grid-cols-2">
            {/* Full name (saved as displayName and username) */}
            <div>
              <label className="block text-xs font-medium text-card-foreground mb-2">
                {copy.fullName}
              </label>
              <input
                type="text"
                name="username"
                value={formData.username}
                onChange={handleInputChange}
                required
                className="w-full h-11 px-3 rounded-lg border border-border bg-card text-sm text-card-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring transition-all"
                placeholder={copy.namePlaceholder}
              />
            </div>

            {/* Email */}
            <div>
              <label className="block text-xs font-medium text-card-foreground mb-2">
                {copy.email}
              </label>
              <input
                type="email"
                name="email"
                value={formData.email}
                onChange={handleInputChange}
                required
                className="w-full h-11 px-3 rounded-lg border border-border bg-card text-sm text-card-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring transition-all"
                placeholder="jane@example.com"
              />
            </div>

            {/* Password */}
            <div>
              <label className="block text-xs font-medium text-card-foreground mb-2">
                {copy.password}
              </label>
              <div className="relative">
                <input
                  type={showPassword ? "text" : "password"}
                  name="password"
                  value={formData.password}
                  onChange={handleInputChange}
                  required
                  minLength={6}
                  className="w-full h-11 px-3 pr-10 rounded-lg border border-border bg-card text-sm text-card-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring transition-all"
                  placeholder={copy.passwordPlaceholder}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-muted-foreground hover:text-foreground rounded transition-colors"
                  aria-label={showPassword ? copy.hidePassword : copy.showPassword}
                >
                  {showPassword ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>

            {/* Phone Number */}
            <div>
              <label className="block text-xs font-medium text-card-foreground mb-2">
                {copy.phone}
              </label>
              <input
                type="tel"
                name="phoneNumber"
                value={formData.phoneNumber}
                onChange={handleInputChange}
                className="w-full h-11 px-3 rounded-lg border border-border bg-card text-sm text-card-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring transition-all"
                placeholder="+264 81 234 5678"
              />
            </div>

            {/* Assigned Coach (admin only), with an empty cell so Goals and Program stay on one row */}
            {coachRole === "admin" && (
              <>
                <div>
                  <label className="block text-xs font-medium text-card-foreground mb-2">
                    {t.coach}
                  </label>
                  <select
                    name="assignedCoach"
                    value={formData.assignedCoach || coachUid}
                    onChange={(e) => setFormData(prev => ({ ...prev, assignedCoach: e.target.value }))}
                    className="w-full h-11 px-3 rounded-lg border border-border bg-card text-sm text-card-foreground focus:outline-none focus:ring-2 focus:ring-ring transition-all appearance-none"
                  >
                    {!coaches.some((coach) => coach.id === coachUid) && (
                      <option value={coachUid}>{copy.me}</option>
                    )}
                    {coaches.map((coach) => (
                      <option key={coach.id} value={coach.id}>
                        {coachLabel(coach)}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="hidden sm:block" />
              </>
            )}

            {/* Goals */}
            <div>
              <label className="block text-xs font-medium text-card-foreground mb-2">
                {copy.goals}
              </label>
              <textarea
                name="goals"
                value={formData.goals}
                onChange={(e) => setFormData(prev => ({ ...prev, goals: e.target.value }))}
                className="w-full h-28 px-3 py-2 rounded-lg border border-border bg-card text-sm text-card-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring transition-all resize-none"
                placeholder={copy.goalsPlaceholder}
              />
            </div>

            {/* Training Program */}
            <div>
              <label className="block text-xs font-medium text-card-foreground mb-2">
                {copy.program}
              </label>
              <select
                name="currentProgram"
                value={formData.currentProgram}
                onChange={(e) => setFormData(prev => ({ ...prev, currentProgram: e.target.value }))}
                disabled={loadingPrograms && programs.length === 0}
                className="w-full h-11 px-3 rounded-lg border border-border bg-card text-sm text-card-foreground focus:outline-none focus:ring-2 focus:ring-ring transition-all appearance-none"
              >
                <option value="">{copy.selectProgram}</option>
                {programs.map((program) => (
                  <option key={program.id} value={program.id}>
                    {t.placeholders[program.name] ?? program.name}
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
            onClick={resetForm}
            className="whitespace-nowrap h-10 px-4 rounded-lg text-xs text-muted-foreground font-medium hover:text-card-foreground hover:bg-accent transition-colors"
          >
            {copy.reset}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="whitespace-nowrap h-10 px-4 rounded-lg border border-border bg-card text-xs text-card-foreground font-medium hover:bg-accent transition-colors"
          >
            {t.common.cancel}
          </button>
          <button
            onClick={handleSubmit}
            disabled={loading || !formData.username || !formData.email || !formData.password || formData.password.length < 6}
            className="whitespace-nowrap h-10 px-5 rounded-lg bg-action text-white text-xs font-medium hover:bg-action-hover transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {loading ? copy.adding : t.common.addClient}
          </button>
        </div>
      </div>
    </div>
  );
}
