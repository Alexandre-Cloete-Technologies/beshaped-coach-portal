"use client";

import { usePathname } from "next/navigation";
import { Languages } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import SignedInUser from "./SignedInUser";
import { useLocale, useMessages } from "@/lib/i18n/LocaleProvider";
import { navItems, isNavItemActive, navItemActiveClass, navItemIdleClass } from "./navItems";

export default function Sidebar() {
  const pathname = usePathname();
  const { locale, toggleLocale } = useLocale();
  const t = useMessages();
  return (
    <aside className="fixed left-0 top-0 h-screen w-[220px] bg-sidebar flex flex-col border-r border-sidebar-border">
      {/* Logo Section */}
      <div className="p-5 flex items-center gap-3">
        <div className="w-10 h-10 rounded-xl bg-neutral-900 flex items-center justify-center">
          <Image
            src={"/logotwo.png"}
            alt="Company Logo"
            width={40}
            height={50}
            className="h-auto w-full object-contain"
          />
        </div>
        <div className="min-w-0">
          <p className="whitespace-nowrap text-[15px] font-semibold leading-tight tracking-tight text-sidebar-foreground">
            BeShaped Fitness
          </p>
          <span className="text-xs text-muted-foreground">{t.coachPortal}</span>
        </div>
      </div>

      <nav className="flex-1 px-3 py-4">
        <ul className="space-y-1">
          {navItems.map(({ icon: Icon, label, href }) => (
            <li key={label}>
              <Link
                href={href}
                className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm transition-colors ${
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
      <div className="p-3 border-t border-sidebar-border">
        <button
          type="button"
          onClick={toggleLocale}
          aria-label={locale === "en" ? t.switchToAfrikaans : t.switchToEnglish}
          className="flex w-full items-center gap-3 px-3 py-2.5 rounded-lg text-sm text-muted-foreground hover:bg-accent hover:text-accent-foreground transition-colors"
        >
          <Languages size={20} />
          {locale === "en" ? "Afrikaans" : "English"}
        </button>

        {/* User Profile */}
        <SignedInUser />
      </div>
    </aside>
  );
}
