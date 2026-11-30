import {
  LayoutDashboard,
  Users,
  Calendar,
  Library,
  Dumbbell,
  ClipboardList,
  UtensilsCrossed,
  type LucideIcon,
} from "lucide-react";
import type { Messages } from "@/lib/i18n/messages";

/** The portal's main menu, shared by the left Sidebar and the top Navbar (builder pages) so they never differ. */
export interface NavItem {
  icon: LucideIcon;
  label: keyof Messages["nav"];
  href: string;
}

export const navItems: NavItem[] = [
  { icon: LayoutDashboard, label: "dashboard", href: "/" },
  { icon: Users, label: "clients", href: "/clients" },
  { icon: ClipboardList, label: "assessment", href: "/assessment" },
  { icon: Calendar, label: "programs", href: "/programs" },
  { icon: Library, label: "exercises", href: "/exercises" },
  { icon: Dumbbell, label: "workouts", href: "/workouts" },
  { icon: UtensilsCrossed, label: "nutrition", href: "/nutrition" },
];

/** Whether a menu item is the current section (the dashboard only matches "/" exactly). */
export function isNavItemActive(href: string, pathname: string): boolean {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}

/** Same look in both menus: green tint and medium weight for the current section, regular grey for the rest. */
export const navItemActiveClass =
  "bg-beshaped-green/10 font-medium text-beshaped-dark-green dark:bg-beshaped-green/15 dark:text-beshaped-green";
export const navItemIdleClass = "text-muted-foreground hover:bg-accent hover:text-accent-foreground";
