import type { Metadata } from "next";
import { serverMessages } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await serverMessages()).nav.assessment };
}

export default function AssessmentLayout({ children }: { children: React.ReactNode }) {
  return children;
}
