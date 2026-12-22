// The iOS app's copy of the lessons: generated/app/openings.json, written by the content build
// (src/build.ts) and bundled by scripts/export-ios.ts. It is exactly the Opening[] the site
// reads, plus `legal` on every learner step: every legal move from that step's fenBefore, as
// sorted UCI. The app checks a learner's move with `legal.contains(uci)`, so it carries no
// chess rules of its own (apps/ios/CONTRACT.md). Opponent steps have no `legal` key: the
// opponent's move is simply the line's next step.
import { legalUcis } from "@chesshouse/shared/chess";
import type { Line, Opening, Step } from "./types";

export type AppStep = Step & { legal?: string[] };
export type AppLine = Omit<Line, "steps"> & { steps: AppStep[] };
export type AppOpening = Omit<Opening, "lines"> & { lines: AppLine[] };

export function toAppOpenings(openings: Opening[]): AppOpening[] {
    return openings.map((o) => ({
        ...o,
        lines: o.lines.map((l) => ({
            ...l,
            steps: l.steps.map((s) =>
                s.color === o.side ? { ...s, legal: legalUcis(s.fenBefore) } : s,
            ),
        })),
    }));
}

// What check-openings asserts about the app JSON: every learner step has a non-empty `legal`
// holding its own move, and no opponent step has one.
export function appJsonProblems(app: AppOpening[]): string[] {
    const problems: string[] = [];
    for (const o of app) {
        for (const l of o.lines) {
            for (const s of l.steps) {
                const at = `${o.slug}/${l.id}, ply ${s.ply} (${s.san})`;
                if (s.color === o.side) {
                    if (!Array.isArray(s.legal) || s.legal.length === 0) {
                        problems.push(`${at}: learner step has no legal moves`);
                    } else if (!s.legal.includes(s.uci)) {
                        problems.push(`${at}: legal moves lack the played move ${s.uci}`);
                    }
                } else if ("legal" in s) {
                    problems.push(`${at}: opponent step carries legal moves`);
                }
            }
        }
    }
    return problems;
}
