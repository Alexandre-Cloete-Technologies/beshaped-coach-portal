"use client";

import { useEffect } from "react";
import { Button } from "@/components/ui/button";

interface PhaseDescriptionModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  value: string;
  onChange: (value: string) => void;
  onSave: () => void;
  placeholder?: string;
  cancelLabel?: string;
  doneLabel?: string;
}

/** Notes for one phase of a program. "Done" applies them to the program (it's saved with the program). */
export default function PhaseDescriptionModal({
  isOpen,
  onClose,
  title,
  subtitle = "The focus and goals of this phase.",
  value,
  onChange,
  onSave,
  placeholder = "e.g. Build a strength base: 3 full-body sessions a week, moderate weights.",
  cancelLabel = "Cancel",
  doneLabel = "Done",
}: PhaseDescriptionModalProps) {
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-xl border border-border bg-card shadow-2xl"
      >
        <div className="border-b border-border px-6 py-4 shrink-0">
          <h3 className="text-lg font-semibold text-card-foreground">{title}</h3>
          <p className="text-sm text-muted-foreground mt-0.5">{subtitle}</p>
        </div>
        <div className="px-6 py-4 flex-1 min-h-0 overflow-hidden">
          <textarea
            value={value}
            onChange={(e) => onChange(e.target.value)}
            rows={12}
            className="w-full h-full min-h-[280px] px-3 py-2 text-sm border border-border rounded-lg bg-card text-card-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring resize-y"
            placeholder={placeholder}
            autoFocus
          />
        </div>
        <div className="flex items-center justify-end gap-2 border-t border-border px-6 py-4 shrink-0">
          <Button variant="ghost" onClick={onClose}>
            {cancelLabel}
          </Button>
          <Button onClick={onSave}>{doneLabel}</Button>
        </div>
      </div>
    </div>
  );
}
