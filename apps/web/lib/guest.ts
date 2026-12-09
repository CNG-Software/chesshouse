// Guest identity for Phase 1a (no accounts). Lives in localStorage: an id that never changes
// and a display name the player can edit. The game server accepts it only with ALLOW_GUESTS=1.
"use client";

export type Guest = { id: string; name: string };

const KEY = "chesshouse.guest";

export function getGuest(): Guest {
    try {
        const saved = JSON.parse(localStorage.getItem(KEY) ?? "null") as Guest | null;
        if (saved?.id && saved.name) return saved;
    } catch {
        // Corrupt entry: fall through and replace it.
    }
    const guest = {
        id: crypto.randomUUID(),
        name: `Guest ${Math.floor(1000 + Math.random() * 9000)}`,
    };
    localStorage.setItem(KEY, JSON.stringify(guest));
    return guest;
}

// Same rule as cleanName in apps/game/src/auth.ts: letters, digits, space, _ and -, 2-20 chars.
export function cleanGuestName(raw: string): string | null {
    const name = raw
        .replace(/[^\p{L}\p{N} _-]/gu, "")
        .trim()
        .slice(0, 20);
    return name.length >= 2 ? name : null;
}

export function setGuestName(name: string): Guest {
    const guest = { ...getGuest(), name };
    localStorage.setItem(KEY, JSON.stringify(guest));
    return guest;
}
