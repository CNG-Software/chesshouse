// The Analysis board's line: a starting position (the usual one, a diagram's, or one set up by
// hand) and the moves played from it, with a place in them. The Swift twin of
// apps/web/lib/analysis.ts, the REFERENCE; AnalysisLineTests holds it to the "line" cases of
// fixtures/analysis-vectors.json. Pure Foundation, Linux-safe.
import Foundation

struct AnalysisLine: Equatable, Sendable {
    let start: String
    private(set) var moves: [ReplayPly] = []
    // How many of the moves are on the board. The rest stay ahead until another move is played.
    private(set) var at = 0

    init(start: String = GameReplay.startFen) { self.start = start }

    // The position on the board.
    var fen: String { at == 0 ? start : moves[at - 1].fen }

    // Plays a move from the position on the board; nil when it's illegal. The move already next
    // in the line only steps forward; any other replaces what was ahead.
    func played(uci: String) -> AnalysisLine? {
        guard let move = BoardPosition(fen: fen)?.play(uci: uci)?.move else { return nil }
        if moves.indices.contains(at), moves[at].uci == move.uci { return stepped(to: at + 1) }
        var next = self
        next.moves = moves.prefix(at) + [move]
        next.at = next.moves.count
        return next
    }

    func stepped(to ply: Int) -> AnalysisLine {
        var next = self
        next.at = max(0, min(moves.count, ply))
        return next
    }
}
