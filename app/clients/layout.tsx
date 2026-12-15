import type { Metadata } from "next";
import { serverMessages } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await serverMessages()).nav.clients };
}

export default function ClientsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
