import type { Metadata } from "next";
import { serverMessages } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await serverMessages();
  // In full: the root layout's "%s · site" template only reaches the first level of pages.
  return { title: `${t.exerciseForm.newTitle} · BeShaped ${t.coachPortal}` };
}

export default function NewExerciseLayout({ children }: { children: React.ReactNode }) {
  return children;
}
