"use client";

import { useState } from "react";
import { HardDriveUpload, Loader2 } from "lucide-react";
import { useSignedInCoach } from "@/lib/auth/AuthProvider";
import { useMessages } from "@/lib/i18n/LocaleProvider";
import { findBrowserData, importBrowserData, markBrowserDataHandled, type BrowserData } from "../lib/browserImport";

/**
 * Offers, once per browser, to copy the plans, meals, foods and defaults this browser kept before nutrition moved to
 * Firestore. Shown on the nutrition library pages; nothing shows when the browser holds nothing from before.
 */
export default function BrowserImportBanner() {
  const t = useMessages();
  const copy = t.nutritionData;
  const author = useSignedInCoach();
  const [data, setData] = useState<BrowserData | null>(() => findBrowserData());
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: "done" | "error"; text: string } | null>(null);

  if (message) {
    return (
      <div
        role={message.kind === "error" ? "alert" : "status"}
        className={`mb-6 rounded-xl border px-4 py-3 text-sm ${
          message.kind === "error" ? "border-destructive/40 text-destructive" : "border-border bg-card text-card-foreground"
        }`}
      >
        {message.text}
      </div>
    );
  }
  if (!data) return null;

  const counts = copy.browserDataCounts(data.plans.length, data.meals.length, data.foods.length);

  const runImport = async () => {
    setBusy(true);
    try {
      const result = await importBrowserData(data, author, { plan: t.nutrition.untitled, meal: t.nutrition.untitledMeal });
      markBrowserDataHandled("imported", author.uid);
      setData(null);
      setMessage({ kind: "done", text: copy.importDone(result.plans, result.meals, result.foods, result.skipped) });
    } catch (error) {
      console.error("Error importing nutrition data from this browser:", error);
      setMessage({ kind: "error", text: copy.importFailed });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mb-6 flex flex-col gap-3 rounded-xl border border-border bg-card px-4 py-3 shadow-sm sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-start gap-3">
        <HardDriveUpload className="mt-0.5 h-5 w-5 shrink-0 text-beshaped-dark-green" aria-hidden />
        <div>
          <p className="text-sm font-medium text-card-foreground">{copy.browserDataTitle}</p>
          <p className="text-sm text-muted-foreground">{copy.browserDataHint(counts)}</p>
        </div>
      </div>
      <div className="flex shrink-0 gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            markBrowserDataHandled("dismissed", author.uid);
            setData(null);
          }}
          className="h-9 rounded-lg border border-border bg-card px-3 text-sm font-medium text-card-foreground transition-colors hover:bg-muted disabled:opacity-60"
        >
          {copy.dismissImport}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void runImport()}
          className="inline-flex h-9 items-center gap-2 rounded-lg bg-action px-3 text-sm font-medium text-white shadow-sm transition-colors hover:bg-action-hover disabled:opacity-60"
        >
          {busy && <Loader2 className="h-4 w-4 animate-spin" />}
          {copy.importNow}
        </button>
      </div>
    </div>
  );
}
