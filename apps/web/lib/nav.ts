// The site's sections, shared by the header (from sm up) and the bottom tab bar (phones). Games
// is there only while the Chess.com feature is switched on.
import { BookOpen, CalendarCheck, Grid3x3, Swords, type LucideIcon } from "lucide-react";

export type NavItem = { href: string; label: string; icon: LucideIcon };

export const NAV: readonly NavItem[] = [
    { href: "/openings", label: "Openings", icon: BookOpen },
    { href: "/review", label: "Review", icon: CalendarCheck },
    // lib/chesscom.ts CHESSCOM_GAMES, written out: importing it would bring the Chess.com code
    // into every page.
    ...(process.env.NEXT_PUBLIC_CHESSCOM_GAMES === "1"
        ? [{ href: "/games", label: "Games", icon: Swords }]
        : []),
    { href: "/analysis", label: "Analysis", icon: Grid3x3 },
];

// A section is active on its own page and on every page below it.
export const isActive = (pathname: string, href: string) =>
    pathname === href || pathname.startsWith(`${href}/`);
