// The repertoire drill's rules: the Swift twin of apps/web/lib/repertoire-drill.ts, replayed
// against fixtures/progress-vectors.json ("repertoire" cases) so both pick and match lines the
// same way (docs/decisions/learning.md). The opponent picks one of the learner's starred lines;
// a learner move that continues another same-side starred line is right and switches to it.
import Foundation

// A line the drill can pick: every line (sidelines too) of every starred opening, as on the web.
struct DrillTarget: Hashable, Sendable, Identifiable {
    let key: String
    let slug: String
    let openingName: String
    let side: Side
    let line: Line
    var id: String { key }
}

enum RepertoireDrill {
    static func targets(_ openings: [Opening], starred: Set<String>) -> [DrillTarget] {
        openings.filter { starred.contains($0.slug) }.flatMap { o in
            o.lines.map {
                DrillTarget(
                    key: lineKey(o.slug, $0.id), slug: o.slug, openingName: o.name, side: o.side,
                    line: $0)
            }
        }
    }

    // How likely a line is to be picked: due 4, never drilled 2, otherwise 1; +2 when the last
    // drill had a mistake or a shown move.
    static func lineWeight(_ s: ProgressState, _ key: String, now: Date) -> Int {
        let p = s.lines[key]
        let base: Int
        switch ProgressRules.statusOf(p, now: now) {
        case .due: base = 4
        case .new: base = 2
        case .scheduled: base = 1
        }
        let shaky = p?.lastDrill.map { $0.mistakes > 0 || $0.revealed > 0 } ?? false
        return base + (shaky ? 2 : 0)
    }

    // A weighted pick among `keys`. `rand` returns [0, 1). The previous round's key is skipped
    // when there is any other choice.
    static func pickKey(
        _ keys: [String], state: ProgressState, now: Date, rand: () -> Double, avoid: String?
    ) -> String? {
        let pool = keys.count > 1 ? keys.filter { $0 != avoid } : keys
        guard !pool.isEmpty else { return nil }
        let weights = pool.map { lineWeight(state, $0, now: now) }
        var r = rand() * Double(weights.reduce(0, +))
        for (i, w) in weights.enumerated() {
            r -= Double(w)
            if r < 0 { return pool[i] }
        }
        return pool[pool.count - 1]
    }

    static func pickLine(
        _ cands: [DrillTarget], state: ProgressState, now: Date, rand: () -> Double,
        avoid: String?
    ) -> DrillTarget? {
        let key = pickKey(cands.map(\.key), state: state, now: now, rand: rand, avoid: avoid)
        return cands.first { $0.key == key }
    }

    // The index of the first line (as UCI moves) that continues `played` with `uci`, if any.
    static func continuationIndex(_ lines: [[String]], played: [String], uci: String) -> Int? {
        lines.firstIndex { moves in
            moves.count > played.count && moves[played.count] == uci
                && played.indices.allSatisfy { moves[$0] == played[$0] }
        }
    }

    // The candidate that continues the moves played so far with `uci`; nil makes it a mistake.
    static func continuation(_ cands: [DrillTarget], played: [String], uci: String)
        -> DrillTarget?
    {
        continuationIndex(cands.map { $0.line.steps.map(\.uci) }, played: played, uci: uci)
            .map { cands[$0] }
    }
}
