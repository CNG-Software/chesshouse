// Replays a recorded game's SAN moves into positions, for the game viewer ("Your games"). The
// Swift twin of apps/web/lib/game-replay.ts, which is the REFERENCE (it plays the moves through
// chess.js); GameReplayVectorTests proves this file equal to it on the "replay" and "line"
// parity vectors.
//
// It never judges a learner's move: lessons still check `step.legal`, computed by the content
// build (non-negotiable 6). It only turns the SAN of a game that was already played on Chess.com
// into squares, which needs knowing which piece could make the move, and Lichess's evaluation
// lines (UCI) from a game's position into SAN for showing. The rules it needs for that are
// ReplayPosition.swift's, shared with the free Analysis board. No draw detection: the game
// already happened.
//
// Reading a SAN works like chess.js's strict parser: every legal move is written as canonical
// SAN (chess.js's disambiguation) and compared with the input, both with "=" and the check and
// annotation marks removed. One match plays it; none (or an unreadable move) ends the replay
// with nil. Pure Foundation, Linux-safe.
import Foundation

struct ReplayPly: Equatable, Sendable {
    let san: String  // as played (from movetext: no + # ! ?)
    let uci: String  // e.g. "e2e4", "e7e8q"
    let fen: String  // the position after this move, exactly as chess.js writes it
    // FEN fields 1-4 (placement, turn, castling, en passant): the key positions are named and
    // evaluated by (OpeningNames, CloudEvalClient). chess.js writes the en-passant square only
    // when a pawn can legally take there (not after 1.e4, not when the taker is pinned).
    var epd: String { fen.split(separator: " ").prefix(4).joined(separator: " ") }
}

// A replayed game's positions (positions[p]: after p plies, positions[0] the start), kept by
// the viewer so an evaluation line starts from any position without replaying the game again.
// Opaque: only GameReplay reads it. (ReplayPly doesn't carry its position: that made replay()
// three times slower, and the list replays thousands of games to name them.)
struct GamePositions: Sendable {
    let all: [ReplayPosition]
    var count: Int { all.count }
}

enum GameReplay {
    static let startFen = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"

    // Every move of a game from the starting position, or nil as soon as a SAN can't be played.
    static func replay(_ sans: [String]) -> [ReplayPly]? {
        var pos = ReplayPosition.start
        var out: [ReplayPly] = []
        out.reserveCapacity(sans.count)
        for san in sans {
            guard let move = pos.move(san: san) else { return nil }
            pos = pos.applying(move)
            out.append(ReplayPly(san: san, uci: move.uci, fen: pos.fen))
        }
        return out
    }

    // The same, keeping every position for line(from:at:ucis:) (the game viewer).
    static func replayKeepingPositions(_ sans: [String]) -> (
        plies: [ReplayPly], positions: GamePositions
    )? {
        var pos = ReplayPosition.start
        var out: [ReplayPly] = []
        var kept = [pos]
        out.reserveCapacity(sans.count)
        kept.reserveCapacity(sans.count + 1)
        for san in sans {
            guard let move = pos.move(san: san) else { return nil }
            pos = pos.applying(move)
            out.append(ReplayPly(san: san, uci: move.uci, fen: pos.fen))
            kept.append(pos)
        }
        return (out, GamePositions(all: kept))
    }

    // A Lichess evaluation line from the position after `sans` (a game's first moves): its moves
    // as standard UCI ("e1g1", not Lichess's king-takes-rook "e1h1") and as SAN the way chess.js
    // writes it ("Nf3", "O-O", "exd6", "e8=Q+", "Qxf7#"). nil as soon as a move can't be played,
    // as apps/web/lib/cloud-eval.ts's normaliseLine and game-replay.ts's line do.
    static func line(after sans: [String], ucis: [String]) -> (ucis: [String], sans: [String])? {
        guard let kept = replayKeepingPositions(sans) else { return nil }
        return line(from: kept.positions, at: sans.count, ucis: ucis)
    }

    // The same from position `p` of a game already replayed, so the viewer never replays the
    // game's moves again for each evaluation line. nil when `p` is out of range.
    static func line(from positions: GamePositions, at p: Int, ucis: [String]) -> (
        ucis: [String], sans: [String]
    )? {
        guard positions.all.indices.contains(p) else { return nil }
        var pos = positions.all[p]
        var outUcis: [String] = []
        var outSans: [String] = []
        for raw in ucis {
            guard let move = pos.move(uci: raw) else { return nil }
            let legal = pos.legalMoves()
            let next = pos.applying(move)
            outUcis.append(move.uci)
            outSans.append(pos.san(move, among: legal, next: next))
            pos = next
        }
        return (outUcis, outSans)
    }

    // Which position stands for a game on its row in the list, as a number of plies played (0 is
    // the start, `total` the end): just after the move that left our line (`leftPly`, 0-based),
    // else the deepest named position (`namedPly`, 1-based, as openingOf gives it), else the
    // final position. Never past `total`.
    static func thumbPly(total: Int, leftPly: Int?, namedPly: Int?) -> Int {
        min(leftPly.map { $0 + 1 } ?? namedPly ?? total, total)
    }

    // chess.js's strippedSan: the first "=" goes, then a trailing check or mate sign with any
    // ?/! after it ("e8=Q+!?" reads as "e8Q").
    static func stripped(_ san: String) -> String {
        var s = san
        if let eq = s.firstIndex(of: "=") { s.remove(at: eq) }
        while let last = s.last, last == "?" || last == "!" { s.removeLast() }
        if let last = s.last, last == "+" || last == "#" { s.removeLast() }
        return s
    }
}
