// Data-free helpers, safe for client components (importing "." would bundle every lesson).

// Stable key for a line across the app (progress storage uses it).
export function lineKey(slug: string, lineId: string): string {
    return `${slug}/${lineId}`;
}
