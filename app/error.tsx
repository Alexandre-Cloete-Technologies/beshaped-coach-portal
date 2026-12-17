"use client";

import { useEffect } from "react";
import Link from "next/link";
import { AlertTriangle } from "lucide-react";
import Sidebar from "./components/Sidebar";
import { Button, buttonVariants } from "@/components/ui/button";
import { useMessages } from "@/lib/i18n/LocaleProvider";

/**
 * Shown when a page crashes while rendering, instead of Next.js's default error screen. "Try again" re-renders
 * the page; the error is logged for debugging (an error-monitoring service would hook in here).
 */
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = useMessages();
  useEffect(() => {
    console.error("Page error:", error);
  }, [error]);

  return (
    <div className="min-h-screen bg-background">
      <Sidebar />
      <main className="lg:ml-[220px] min-h-screen flex items-center justify-center p-8">
        <div className="max-w-md text-center">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-red-100 dark:bg-red-900/30">
            <AlertTriangle className="h-6 w-6 text-red-600 dark:text-red-400" />
          </div>
          <h1 className="text-2xl font-semibold text-foreground">{t.errors.title}</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            {t.errors.message}
          </p>
          <div className="mt-6 flex items-center justify-center gap-3">
            <Button onClick={reset}>{t.common.tryAgain}</Button>
            <Link href="/" className={buttonVariants({ variant: "outline" })}>
              {t.errors.backToDashboard}
            </Link>
          </div>
          {error.digest && <p className="mt-4 text-xs text-muted-foreground">{t.errors.reference(error.digest)}</p>}
        </div>
      </main>
    </div>
  );
}
