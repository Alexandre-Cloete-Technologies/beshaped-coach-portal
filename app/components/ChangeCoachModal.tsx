"use client";

import { useState } from "react";
import { UserCog } from "lucide-react";
import { useMessages } from "@/lib/i18n/LocaleProvider";
import { setClientCoach, useStaffLabel, type StaffMember } from "@/lib/staff";
import { useToast } from "@/lib/toast";

/** Admin only: choose which coach a client belongs to. Mount it when it opens, so it starts from the current coach. */
export default function ChangeCoachModal({
  client,
  staff,
  onClose,
  onChanged,
}: {
  client: { id: string; name: string; coachId: string | null };
  staff: StaffMember[];
  onClose: () => void;
  onChanged: (coachId: string | null) => void;
}) {
  const t = useMessages();
  const copy = t.changeCoach;
  const toast = useToast();
  const staffLabel = useStaffLabel();
  // An id that isn't a coach's (a removed account, old data) counts as no coach.
  const current = staff.some((s) => s.id === client.coachId) ? (client.coachId ?? "") : "";
  const [selected, setSelected] = useState(current);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);

  const close = () => {
    if (!saving) onClose();
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setFailed(false);
    try {
      await setClientCoach(client.id, selected || null);
    } catch (error) {
      console.error("Error changing the client's coach:", error);
      setFailed(true);
      setSaving(false);
      return;
    }
    const coach = staff.find((s) => s.id === selected);
    toast.success(coach ? copy.saved(client.name, t.placeholders[coach.name] ?? coach.name) : copy.savedNone(client.name));
    onChanged(selected || null);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={close} />
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby="change-coach-title"
        onSubmit={(e) => void save(e)}
        onKeyDown={(e) => {
          if (e.key === "Escape") close();
        }}
        className="relative mx-4 w-full max-w-md rounded-2xl border border-border bg-card p-6 shadow-2xl duration-200 animate-in fade-in zoom-in-95"
      >
        <div className="mb-4 flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-muted">
            <UserCog className="h-5 w-5 text-muted-foreground" aria-hidden />
          </div>
          <h2 id="change-coach-title" className="min-w-0 break-words text-lg font-semibold text-card-foreground">
            {copy.title(client.name)}
          </h2>
        </div>
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium text-card-foreground">{t.coach}</span>
          <select
            value={selected}
            onChange={(e) => setSelected(e.target.value)}
            disabled={saving}
            autoFocus
            className="h-10 w-full rounded-lg border border-border bg-background px-3 text-sm text-card-foreground focus:outline-none focus:ring-2 focus:ring-ring"
          >
            <option value="">{copy.noCoach}</option>
            {staff.map((member) => (
              <option key={member.id} value={member.id}>
                {staffLabel(member)}
              </option>
            ))}
          </select>
        </label>
        <p className="mt-3 text-sm text-muted-foreground">{selected ? (current && current !== selected ? `${copy.hint} ${copy.previousHint}` : copy.hint) : copy.noCoachHint}</p>
        {failed && (
          <p role="alert" className="mt-3 text-sm text-red-600 dark:text-red-400">
            {copy.failed}
          </p>
        )}
        <div className="mt-6 flex justify-end gap-3">
          <button
            type="button"
            onClick={close}
            disabled={saving}
            className="rounded-lg bg-muted px-4 py-2 text-sm font-semibold text-muted-foreground transition-colors hover:bg-accent disabled:opacity-50"
          >
            {t.common.cancel}
          </button>
          <button
            type="submit"
            disabled={saving || selected === current}
            className="rounded-lg bg-action px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-action-hover disabled:opacity-50"
          >
            {saving ? copy.saving : copy.save}
          </button>
        </div>
      </form>
    </div>
  );
}
