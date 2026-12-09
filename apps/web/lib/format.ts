import { formatCents } from "@chesshouse/shared/money";

// Whole-dollar amounts show without cents ($35, not $35.00); anything else keeps them.
export function money(cents: number): string {
    return cents % 100 === 0 ? formatCents(cents).replace(/\.00$/, "") : formatCents(cents);
}

// m:ss, or s.t under 10 seconds (when every tenth matters).
export function clock(ms: number): string {
    if (ms < 10_000) return (Math.floor(ms / 100) / 10).toFixed(1);
    const total = Math.ceil(ms / 1000);
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

export function timeControlLabel(tc: string): string {
    const [minutes, increment] = tc.split("+").map(Number) as [number, number];
    const speed =
        minutes < 3 ? "Bullet" : minutes < 10 ? "Blitz" : minutes < 30 ? "Rapid" : "Classical";
    return `${minutes}+${increment} · ${speed}`;
}

const REASONS: Record<string, string> = {
    checkmate: "by checkmate",
    resignation: "by resignation",
    timeout: "on time",
    abandoned: "by abandonment",
    stalemate: "by stalemate",
    insufficient_material: "by insufficient material",
    threefold: "by threefold repetition",
    fifty_move: "by the fifty-move rule",
    aborted: "before the first move",
};

export function reasonText(reason: string): string {
    return REASONS[reason] ?? reason.replace(/_/g, " ");
}
