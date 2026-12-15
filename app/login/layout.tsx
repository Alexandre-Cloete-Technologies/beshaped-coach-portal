import type { Metadata } from "next";
import { serverMessages } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await serverMessages()).login.title };
}

export default function LoginLayout({ children }: { children: React.ReactNode }) {
  return children;
}
