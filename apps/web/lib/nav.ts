// The site's three sections, shared by the header (from sm up) and the bottom tab bar (phones).
import { BookOpen, CalendarCheck, Compass, type LucideIcon } from "lucide-react";

export type NavItem = { href: string; label: string; icon: LucideIcon };

export const NAV: readonly NavItem[] = [
    { href: "/openings", label: "Openings", icon: BookOpen },
    { href: "/review", label: "Review", icon: CalendarCheck },
    { href: "/explore", label: "Explore", icon: Compass },
];

// A section is active on its own page and on every page below it.
export const isActive = (pathname: string, href: string) =>
    pathname === href || pathname.startsWith(`${href}/`);
