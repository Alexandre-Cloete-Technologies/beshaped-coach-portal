"use client";

import { AlertCircle } from "lucide-react";
import { useMessages } from "@/lib/i18n/LocaleProvider";
import { Button } from "@/components/ui/button";
import { NutritionSkeleton } from "./NutritionShell";
import { combinedStatus, type LiveSnapshot } from "../lib/liveCollection";

/**
 * Shows the page once the nutrition data it needs has loaded from Firestore (foods, meals, plans), a skeleton
 * until then, and an error with a retry if a collection can't be read.
 */
export default function NutritionDataGate({
  snapshots,
  onRetry,
  children,
}: {
  snapshots: LiveSnapshot<unknown>[];
  onRetry: () => void;
  children: React.ReactNode;
}) {
  const status = combinedStatus(...snapshots);
  if (status === "loading") return <NutritionSkeleton />;
  if (status === "error") return <NutritionLoadError onRetry={onRetry} />;
  return <>{children}</>;
}

/** The page-level "couldn't load" state with a retry. */
export function NutritionLoadError({ onRetry }: { onRetry: () => void }) {
  const copy = useMessages().nutritionData;
  return (
    <div className="p-4 sm:p-6 lg:p-8">
      <div role="alert" className="flex flex-col items-center rounded-xl border border-border bg-card px-6 py-16 text-center">
        <AlertCircle className="h-6 w-6 text-destructive" aria-hidden />
        <h1 className="mt-3 text-lg font-semibold text-card-foreground">{copy.loadFailed}</h1>
        <p className="mt-1 max-w-sm text-sm text-muted-foreground">{copy.loadFailedHint}</p>
        <Button className="mt-6" variant="outline" onClick={onRetry}>
          {copy.retry}
        </Button>
      </div>
    </div>
  );
}
