import type { Metadata } from "next";
import Link from "next/link";
import { SearchX } from "lucide-react";
import Sidebar from "./components/Sidebar";
import { buttonVariants } from "@/components/ui/button";
import { serverMessages } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await serverMessages()).errors.notFoundTitle };
}

/** Shown for any URL that doesn't match a page (and when a page calls notFound()). */
export default async function NotFound() {
  const t = (await serverMessages()).errors;
  return (
    <div className="min-h-screen bg-background">
      <Sidebar />
      <main className="lg:ml-[220px] min-h-screen flex items-center justify-center p-8">
        <div className="max-w-md text-center">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-muted">
            <SearchX className="h-6 w-6 text-muted-foreground" />
          </div>
          <h1 className="text-2xl font-semibold text-foreground">{t.notFoundTitle}</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            {t.notFoundMessage}
          </p>
          <Link href="/" className={buttonVariants({ className: "mt-6" })}>
            {t.backToDashboard}
          </Link>
        </div>
      </main>
    </div>
  );
}
