"use client";

import { useMessages } from "@/lib/i18n/LocaleProvider";
import { Badge } from "./Panel";
import type { LogStatus } from "../lib/clientLogs";

/** A workoutLog's status as a coloured label. */
export default function StatusBadge({ status }: { status: LogStatus }) {
  const copy = useMessages().clientDetail;
  if (status === "completed") return <Badge tone="success">{copy.completed}</Badge>;
  if (status === "in-progress") return <Badge tone="warning">{copy.inProgress}</Badge>;
  if (status === "skipped") return <Badge tone="danger">{copy.skipped}</Badge>;
  return <Badge>{copy.scheduled}</Badge>;
}
