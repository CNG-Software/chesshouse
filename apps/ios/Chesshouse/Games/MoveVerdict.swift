// Pure: how good a played move was, from the Lichess cloud evaluations of the positions before
// and after it (Games/CloudEvalClient.swift). The Swift twin of apps/web/lib/move-verdict.ts,
// which is the REFERENCE; GameAnalysisVectorTests proves them equal on the "moveVerdict" and
// "evalText" parity vectors (numbers within 1e-9). No chess rules here. Pure Foundation,
// Linux-safe.
import Foundation

// One evaluation line, as cloud-eval.ts's EvalLine: standard UCI from the position, best first,
// and either centipawns or a mate count, both from WHITE's point of view (+ = White better;
// mate +3 = White mates in 3, -2 = Black mates in 2).
struct EvalLine: Codable, Equatable, Sendable {
    let ucis: [String]
    var cp: Double? = nil
    var mate: Int? = nil
}

// A position's evaluation: its lines best first (1...3) and the search depth.
struct CloudEval: Codable, Equatable, Sendable {
    let depth: Int
    let lines: [EvalLine]
}

enum MoveVerdict: String, Codable, Sendable, CaseIterable {
    case book, best, good, inaccuracy, mistake, blunder
}

enum MoveVerdicts {
    // The bands of winning chance lost, worst first.
    static let blunder = 0.15
    static let mistake = 0.10
    static let inaccuracy = 0.05

    // The winning chance (0...1) a line gives `side`: 1 / (1 + e^(-0.00368 * cp)) from that
    // side's view; a mate for `side` is 1, a mate against it is 0.
    static func winChance(_ line: EvalLine, _ side: Side) -> Double {
        // A mate for White (positive) is a win for White; mate 0 counts as Black's, as on the web.
        if let mate = line.mate { return (mate > 0) == (side == .white) ? 1 : 0 }
        let cp = line.cp ?? 0
        return 1 / (1 + exp(-k * (side == .white ? cp : -cp)))
    }

    private static let k = 0.00368

    // How much winning chance the mover lost: the best line's chance minus the played move's
    // (its own entry in `before.lines`, from the same search, else the best line of `after`),
    // never negative. nil when it can't be told.
    static func chanceLost(
        before: CloudEval?, after: CloudEval?, playedUci: String, mover: Side
    ) -> Double? {
        guard let best = before?.lines.first,
            let played = playedChance(before, after, playedUci, mover)
        else { return nil }
        return max(0, winChance(best, mover) - played)
    }

    // "book" whenever `book` (in our line, or the position after it is a named opening),
    // whatever the evaluations say; "best" when the played move starts before's best line;
    // otherwise the band of the chance lost. nil when it can't be told.
    static func verdict(
        before: CloudEval?, after: CloudEval?, playedUci: String, mover: Side, book: Bool
    ) -> MoveVerdict? {
        if book { return .book }
        guard let best = before?.lines.first else { return nil }
        if best.ucis.first == playedUci { return .best }
        guard
            let lost = chanceLost(
                before: before, after: after, playedUci: playedUci, mover: mover)
        else { return nil }
        return band(drop: lost)
    }

    // The band a drop in winning chance falls in: an edge belongs to the worse band (>=), as in
    // move-verdict.ts. Exposed so a unit test can pin the edges exactly, which the vectors can't.
    static func band(drop: Double) -> MoveVerdict {
        if drop >= blunder { return .blunder }
        if drop >= mistake { return .mistake }
        if drop >= inaccuracy { return .inaccuracy }
        return .good
    }

    private static func playedChance(
        _ before: CloudEval?, _ after: CloudEval?, _ playedUci: String, _ mover: Side
    ) -> Double? {
        if let own = before?.lines.first(where: { $0.ucis.first == playedUci }) {
            return winChance(own, mover)
        }
        if let next = after?.lines.first { return winChance(next, mover) }
        return nil
    }

    // An evaluation, short, from White's view: "+0.3", "−1.1" (U+2212 minus), "0.0"; a mate is
    // "#4" (White mates in 4) or "#−2" (Black mates in 2).
    static func evalText(_ line: EvalLine) -> String {
        if let mate = line.mate { return "#\(mate < 0 ? "\u{2212}" : "")\(abs(mate))" }
        let cp = line.cp ?? 0
        // Tenths of a pawn, half away from zero (|cp| / 10 is exact for whole centipawns).
        let tenths = Int((abs(cp) / 10 + 0.5).rounded(.down))
        if tenths == 0 { return "0.0" }
        return "\(cp > 0 ? "+" : "\u{2212}")\(tenths / 10).\(tenths % 10)"
    }

    // The same in words, for VoiceOver (the web's evalWords in eval-bar.tsx): "White is better,
    // +0.8", "About equal, +0.2", "Black mates in 2".
    static func words(_ line: EvalLine) -> String {
        if let mate = line.mate {
            if mate == 0 { return "Checkmate" }
            return "\(mate > 0 ? "White" : "Black") mates in \(abs(mate))"
        }
        let cp = line.cp ?? 0
        let text = evalText(line)
        if abs(cp) < 50 { return "About equal, \(text)" }
        return "\(cp > 0 ? "White" : "Black") is better, \(text)"
    }
}
