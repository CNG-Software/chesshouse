"use client";

// The game viewer's Lichess cloud evaluations (lib/cloud-eval.ts), asked for politely: the
// opening's positions (`sweep`) one after another when the viewer opens, stopping after
// SWEEP_MISSES positions in a row with no evaluation (or SWEEP_FAILURES failed requests), and
// the positions the learner is looking at (`want`) once they've stayed on screen for WANT_MS, so
// holding an arrow key or dragging the track doesn't ask for every position on the way.
// cloud-eval.ts keeps one request in flight; the sweep and the on-screen positions may each
// have one more waiting behind it, so stepping is never stuck behind a long queue. Everything
// stops on unmount and while the browser is offline (a request already sent still finishes and
// is cached by cloud-eval.ts); a 429 pause (getEval's "paused") waits until pausedUntil() and
// then carries on. "failed" (a network error or a server error, or no answer within SLOW_MS)
// isn't stored: the position is asked again when it is next on screen, so the panel never
// waits forever. Only a null from getEval (a 404) means Lichess has no evaluation.
import { useCallback, useEffect, useRef, useState } from "react";
import { getEval, pausedUntil, type CloudEval } from "@/lib/cloud-eval";

const SWEEP_MISSES = 3;
const SWEEP_FAILURES = 3;
const WANT_MS = 300;
const SLOW_MS = 15_000;

// What the panel can say about a position.
export type EvalStatus = "ready" | "none" | "loading" | "paused" | "offline" | "failed";

export type Evals = {
    get: (fen: string) => CloudEval | null | undefined; // undefined: not known (yet)
    status: (fen: string) => EvalStatus;
};

type Asked = CloudEval | null | "paused" | "failed";

export function useEvals(sweep: string[], want: string[]): Evals {
    const results = useRef(new Map<string, CloudEval | null>());
    const failed = useRef(new Set<string>());
    const [, setTick] = useState(0);
    const [online, setOnline] = useState(() => navigator.onLine !== false);
    const [paused, setPaused] = useState<number | null>(null);

    useEffect(() => {
        const up = () => setOnline(true);
        const down = () => setOnline(false);
        window.addEventListener("online", up);
        window.addEventListener("offline", down);
        return () => {
            window.removeEventListener("online", up);
            window.removeEventListener("offline", down);
        };
    }, []);

    // When a pause ends, the effects below run again.
    useEffect(() => {
        if (paused === null) return;
        const t = window.setTimeout(() => setPaused(null), Math.max(0, paused - Date.now()) + 50);
        return () => window.clearTimeout(t);
    }, [paused]);

    // One position: its evaluation, null (a 404, or aborted: the caller checks its signal),
    // "paused", or "failed" (an error or too slow). Evaluations and 404s are stored; every
    // settled answer is drawn.
    const ask = useCallback(async (fen: string, signal: AbortSignal): Promise<Asked | null> => {
        let timer = 0;
        const slow = new Promise<"failed">((resolve) => {
            timer = window.setTimeout(() => resolve("failed"), SLOW_MS);
        });
        let r: Asked;
        try {
            r = await Promise.race([getEval(fen, { signal }), slow]);
        } catch {
            r = "failed";
        } finally {
            window.clearTimeout(timer);
        }
        if (signal.aborted) return null;
        if (r === "paused") {
            setPaused(pausedUntil() ?? Date.now() + 60_000);
            return r;
        }
        if (r === "failed") failed.current.add(fen);
        else {
            failed.current.delete(fen);
            results.current.set(fen, r);
        }
        setTick((n) => n + 1);
        return r;
    }, []);

    const sweepKey = sweep.join("|");
    const wantKey = want.join("|");
    const active = online && paused === null;

    // The opening, once, in order.
    useEffect(() => {
        if (!active) return;
        const ctrl = new AbortController();
        void (async () => {
            let misses = 0;
            let failures = 0;
            for (const fen of sweepKey.split("|")) {
                if (!fen) continue;
                const known = results.current.get(fen);
                const r = known !== undefined ? known : await ask(fen, ctrl.signal);
                if (ctrl.signal.aborted || r === "paused") return;
                if (r === "failed") {
                    // Not a miss: Lichess may well have it. Asked again when it's on screen.
                    if (++failures >= SWEEP_FAILURES) return;
                    continue;
                }
                misses = r ? 0 : misses + 1;
                if (misses >= SWEEP_MISSES) return;
            }
        })();
        return () => ctrl.abort();
    }, [sweepKey, active, ask]);

    // The positions on screen, once they've stayed there for WANT_MS.
    useEffect(() => {
        if (!active) return;
        const ctrl = new AbortController();
        const t = window.setTimeout(() => {
            void (async () => {
                for (const fen of wantKey.split("|")) {
                    if (!fen || results.current.has(fen)) continue;
                    const r = await ask(fen, ctrl.signal);
                    if (ctrl.signal.aborted || r === "paused") return;
                }
            })();
        }, WANT_MS);
        return () => {
            window.clearTimeout(t);
            ctrl.abort();
        };
    }, [wantKey, active, ask]);

    return {
        get: (fen) => results.current.get(fen),
        status: (fen) => {
            const r = results.current.get(fen);
            if (r !== undefined) return r ? "ready" : "none";
            if (!online) return "offline";
            if (paused !== null) return "paused";
            if (failed.current.has(fen)) return "failed";
            return "loading";
        },
    };
}
