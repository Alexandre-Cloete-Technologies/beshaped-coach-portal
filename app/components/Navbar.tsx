"use client";

import { usePathname } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import { Languages } from "lucide-react";
import SignedInUser from "./SignedInUser";
import { useLocale, useMessages } from "@/lib/i18n/LocaleProvider";
import { navItems, isNavItemActive, navItemActiveClass, navItemIdleClass } from "./navItems";

/**
 * The main menu as a top bar, for full-width editors (program builder, workout editor). Same items, labels, language
 * switch and styles as the left Sidebar. Every label shows only on very wide screens; below that the current section
 * keeps its label and the rest are icons (with tooltips), so the bar never crowds, even with the longer Afrikaans
 * labels.
 */
export default function Navbar() {
  const pathname = usePathname();
  const { locale, toggleLocale } = useLocale();
  const t = useMessages();

  return (
    <header className="sticky top-0 z-50 w-full border-b border-sidebar-border bg-sidebar">
      <div className="flex h-14 min-h-14 items-center justify-between gap-4 px-4 md:px-6">
        <Link href="/" className="flex shrink-0 items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-neutral-900">
            <Image src="/logotwo.png" alt={t.login.logoAlt} width={36} height={36} className="h-auto w-full object-contain" />
          </div>
          <div className="hidden sm:block">
            <p className="whitespace-nowrap text-[15px] font-semibold leading-tight tracking-tight text-sidebar-foreground">
              BeShaped Fitness
            </p>
            <p className="text-xs text-muted-foreground">{t.coachPortal}</p>
          </div>
        </Link>

        <nav className="min-w-0 flex-1" aria-label="Main">
          <ul className="flex items-center justify-center gap-1">
            {navItems.map(({ icon: Icon, label, href }) => {
              const active = isNavItemActive(href, pathname);
              return (
                <li key={label} className="shrink-0">
                  <Link
                    href={href}
                    title={t.nav[label]}
                    aria-label={t.nav[label]}
                    aria-current={active ? "page" : undefined}
                    className={`flex items-center gap-2 rounded-lg px-2.5 py-2 text-sm transition-colors ${
                      active ? navItemActiveClass : navItemIdleClass
                    }`}
                  >
                    <Icon size={18} />
                    <span className={active ? "hidden lg:inline" : "hidden 2xl:inline"}>{t.nav[label]}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={toggleLocale}
            title={locale === "en" ? t.switchToAfrikaans : t.switchToEnglish}
            aria-label={locale === "en" ? t.switchToAfrikaans : t.switchToEnglish}
            className={`flex items-center gap-2 rounded-lg px-2.5 py-2 text-sm transition-colors ${navItemIdleClass}`}
          >
            <Languages size={18} />
            <span className="hidden 2xl:inline">{locale === "en" ? "Afrikaans" : "English"}</span>
          </button>
          <div className="hidden max-w-[240px] border-l border-border pl-4 sm:block">
            <SignedInUser compact />
          </div>
        </div>
      </div>
    </header>
  );
}
