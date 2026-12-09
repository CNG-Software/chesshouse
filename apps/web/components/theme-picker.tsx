"use client";

// Header theme menu: one row per theme with a mini board swatch. Choosing one applies it at
// once and remembers it (lib/theme.ts).
import { Palette } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuLabel,
    DropdownMenuRadioGroup,
    DropdownMenuRadioItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { THEMES, isThemeId, setTheme, useTheme, type Theme } from "@/lib/theme";

export function ThemePicker() {
    const active = useTheme();
    return (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon-sm" aria-label="Theme" title="Theme">
                    <Palette aria-hidden />
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-60">
                <DropdownMenuLabel>Theme</DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuRadioGroup
                    value={active}
                    onValueChange={(v) => isThemeId(v) && setTheme(v)}
                >
                    {THEMES.map((t) => (
                        <DropdownMenuRadioItem key={t.id} value={t.id} className="gap-3 py-2">
                            <Swatch theme={t} />
                            {t.name}
                        </DropdownMenuRadioItem>
                    ))}
                </DropdownMenuRadioGroup>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}

// A 2x2 board corner on the theme's background, with an accent dot.
function Swatch({ theme }: { theme: Theme }) {
    const { light, dark, accent, background } = theme.swatch;
    return (
        <span
            className="relative grid size-7 shrink-0 grid-cols-2 overflow-hidden rounded-sm ring-1 ring-border"
            style={{ backgroundColor: background }}
            aria-hidden
        >
            <span style={{ backgroundColor: light }} />
            <span style={{ backgroundColor: dark }} />
            <span style={{ backgroundColor: dark }} />
            <span style={{ backgroundColor: light }} />
            <span
                className="absolute bottom-0.5 right-0.5 size-2 rounded-full ring-1 ring-black/30"
                style={{ backgroundColor: accent }}
            />
        </span>
    );
}
