// The games the list last showed, in its order and through its filters, so the viewer's "Newer
// game" and "Older game" follow them. Kept in memory only: after a hard reload there is none, and
// the viewer falls back to the whole history, newest first.
// `complete` is false while the list may still grow: older months are loading, or an opening
// filter is waiting for games to be named. The last id isn't the end of the list then.
export type GameOrder = { ids: string[]; complete: boolean };

let order: (GameOrder & { username: string }) | null = null;

export function setGameOrder(username: string, ids: string[], complete: boolean): void {
    order = { username: username.toLowerCase(), ids, complete };
}

// The ids newest first, or null when the list hasn't been open for this player.
export function gameOrder(username: string): GameOrder | null {
    return order?.username === username.toLowerCase()
        ? { ids: order.ids, complete: order.complete }
        : null;
}
