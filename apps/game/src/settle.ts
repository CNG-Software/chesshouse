// The ONE caller of settle_match / refund_match. Money logic lives in Postgres;
// this file only reports the result. Idempotency keys derive from the match id,
// so a retry after a crash can never pay twice.
import { getAdmin } from "./supabase";

export async function settle(
    matchId: string,
    winnerId: string | null,
    endReason: string,
    hold = false,
): Promise<void> {
    const { error } = await getAdmin().rpc("settle_match", {
        p_match_id: matchId,
        p_winner_id: winnerId,
        p_end_reason: endReason,
        p_hold: hold,
        p_idempotency_key: `settle:${matchId}:${hold ? "hold" : "pay"}`,
    });
    if (error) throw new Error(`settle_match failed for ${matchId}: ${error.message}`);
}

export async function refund(matchId: string, reason: string): Promise<void> {
    const { error } = await getAdmin().rpc("refund_match", {
        p_match_id: matchId,
        p_reason: reason,
        p_idempotency_key: `refund:${matchId}`,
    });
    if (error) throw new Error(`refund_match failed for ${matchId}: ${error.message}`);
}
