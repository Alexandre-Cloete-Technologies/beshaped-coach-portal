import type { Metadata } from "next";
import { serverMessages } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await serverMessages()).nav.nutrition };
}

export default function NutritionLayout({ children }: { children: React.ReactNode }) {
  return children;
}
