"use client";

import { Button } from "@/components/ui/button";
import { useMessages } from "@/lib/i18n/LocaleProvider";

export type ProgramBuilderFooterBarProps = {
  saving: boolean;
  submitLabel: string;
  /** Shown next to Save when there's work that isn't saved yet ("Unsaved changes" / "Not saved yet"). */
  unsavedLabel?: string;
  onSave: () => void;
  /** Revert to last loaded/saved program (detail page). Omitted on create flow. */
  onRevertToLastLoaded?: () => void;
  /** Wipe editor to default / run parent clear handler. */
  onClearAll?: () => void;
};

const barWrapClass =
  "pointer-events-auto absolute bottom-0 right-0 left-0 z-40 bg-card/90 backdrop-blur-md border-t border-border px-8 py-3 md:left-[280px]";
const innerClass = "mx-auto flex max-w-[1280px] items-center gap-3";

/**
 * Save is the one green action. Reset and Clear all are quiet text buttons, with Clear all (destructive) kept
 * apart on the left so it isn't clicked by accident next to Save.
 */
export function ProgramBuilderFooterBar({
  saving,
  submitLabel,
  unsavedLabel,
  onSave,
  onRevertToLastLoaded,
  onClearAll,
}: ProgramBuilderFooterBarProps) {
  const copy = useMessages().programs;
  return (
    <div className={barWrapClass}>
      <div className={innerClass}>
        {onClearAll != null && (
          <Button
            variant="ghost"
            onClick={onClearAll}
            disabled={saving}
            className="text-red-600 hover:bg-red-50 hover:text-red-700 dark:text-red-400 dark:hover:bg-red-900/20"
          >
            {copy.clearAll}
          </Button>
        )}
        <div className="ml-auto flex items-center gap-3">
          {unsavedLabel && !saving && (
            <span role="status" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
              <span className="h-2 w-2 rounded-full bg-amber-500" aria-hidden />
              {unsavedLabel}
            </span>
          )}
          {onRevertToLastLoaded != null && (
            <Button variant="ghost" onClick={onRevertToLastLoaded} disabled={saving}>
              {copy.reset}
            </Button>
          )}
          <Button onClick={onSave} disabled={saving}>
            {saving ? copy.saving : submitLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}
