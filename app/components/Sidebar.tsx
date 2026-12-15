"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Languages, Menu, X } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import SignedInUser from "./SignedInUser";
import { useLocale, useMessages } from "@/lib/i18n/LocaleProvider";
import { navItems, isNavItemActive, navItemActiveClass, navItemIdleClass } from "./navItems";

function Brand() {
  const t = useMessages();
  return (
    <div className="flex items-center gap-3">
      <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-neutral-900">
        <Image src={"/logotwo.png"} alt={t.login.logoAlt} width={40} height={50} className="h-auto w-full object-contain" />
      </div>
      <div className="min-w-0">
        <p className="whitespace-nowrap text-[15px] font-semibold leading-tight tracking-tight text-sidebar-foreground">
          BeShaped Fitness
        </p>
        <span className="text-xs text-muted-foreground">{t.coachPortal}</span>
      </div>
    </div>
  );
}

/**
 * The portal's menu. From `lg` up it is fixed on the left (pages offset with `lg:ml-[220px]`); below that a
 * slim top bar shows the brand and a menu button that slides the same menu in over the page.
 */
export default function Sidebar() {
  const pathname = usePathname();
  const { locale, toggleLocale } = useLocale();
  const t = useMessages();
  const [open, setOpen] = useState(false);

  // Escape closes the slide-in menu. (Closed, it is also `invisible` below `lg`, so it is out of the tab order.)
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <>
      {/* Top bar on small screens */}
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-sidebar-border bg-sidebar px-4 lg:hidden">
        <Brand />
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label={t.openMenu}
          aria-expanded={open}
          aria-controls="portal-menu"
          className="rounded-lg p-2 text-sidebar-foreground transition-colors hover:bg-accent"
        >
          <Menu className="h-5 w-5" />
        </button>
      </header>

      {open && (
        <div className="fixed inset-0 z-40 bg-black/40 lg:hidden" onClick={() => setOpen(false)} aria-hidden />
      )}

      <aside
        id="portal-menu"
        className={`fixed left-0 top-0 z-50 flex h-dvh w-[220px] flex-col border-r border-sidebar-border bg-sidebar transition-transform duration-200 lg:z-auto lg:translate-x-0 ${
          open ? "translate-x-0 shadow-xl" : "-translate-x-full max-lg:invisible"
        }`}
      >
        <div className="flex items-center justify-between gap-2 p-5">
          <Brand />
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label={t.closeMenu}
            className="-mr-2 rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-accent lg:hidden"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4">
          <ul className="space-y-1">
            {navItems.map(({ icon: Icon, label, href }) => (
              <li key={label}>
                <Link
                  href={href}
                  onClick={() => setOpen(false)}
                  className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition-colors ${
                    isNavItemActive(href, pathname) ? navItemActiveClass : navItemIdleClass
                  }`}
                >
                  <Icon size={20} />
                  {t.nav[label]}
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        {/* Bottom Section */}
        <div className="border-t border-sidebar-border p-3">
          <button
            type="button"
            onClick={toggleLocale}
            aria-label={locale === "en" ? t.switchToAfrikaans : t.switchToEnglish}
            className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
          >
            <Languages size={20} />
            {locale === "en" ? "Afrikaans" : "English"}
          </button>

          {/* User Profile */}
          <SignedInUser />
        </div>
      </aside>
    </>
  );
}
