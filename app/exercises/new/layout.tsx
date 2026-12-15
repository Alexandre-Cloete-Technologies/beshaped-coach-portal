import type { Metadata } from "next";

export const metadata: Metadata = { title: "New exercise" };

export default function NewExerciseLayout({ children }: { children: React.ReactNode }) {
  return children;
}
