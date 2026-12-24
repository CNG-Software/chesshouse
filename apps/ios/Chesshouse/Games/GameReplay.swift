// Replays a recorded game's SAN moves into positions, for the game viewer ("Your games"). The
// Swift twin of apps/web/lib/game-replay.ts, which is the REFERENCE (it plays the moves through
// chess.js); GameReplayVectorTests proves this file equal to it on the "replay" parity vectors.
//
// This is the app's ONLY chess-rule code (non-negotiable 6's one exception). It never judges a
// learner's move: lessons still check `step.legal`, computed by the content build. It only turns
// the SAN of a game that was already played on Chess.com into squares, which needs knowing
// which piece could make the move. So it knows exactly enough: piece movement, captures, en
// passant, castling (rights, empty and unattacked squares), promotion, and that a move may not
// leave its own king in check. No check, mate or draw detection: the game already happened.
//
// Reading a SAN works like chess.js's strict parser: every legal move is written as canonical
// SAN (chess.js's disambiguation) and compared with the input, both with "=" and the check and
// annotation marks removed. One match plays it; none (or an unreadable move) ends the replay
// with nil. Pure Foundation, Linux-safe.
import Foundation

struct ReplayPly: Equatable, Sendable {
    let san: String  // as played (from movetext: no + # ! ?)
    let uci: String  // e.g. "e2e4", "e7e8q"
    let fen: String  // the position after this move
}

enum GameReplay {
    // Every move of a game from the starting position, or nil as soon as a SAN can't be played.
    static func replay(_ sans: [String]) -> [ReplayPly]? {
        var pos = ReplayPosition.start
        var out: [ReplayPly] = []
        out.reserveCapacity(sans.count)
        for san in sans {
            // chess.js reads "--" as a null move; a recorded game never has one.
            if san == "--" { return nil }
            let want = stripped(san)
            let legal = pos.legalMoves()
            let found = legal.filter { pos.sanKey($0, among: legal) == want }
            guard found.count == 1, let move = found.first else { return nil }
            pos = pos.applying(move)
            out.append(ReplayPly(san: san, uci: move.uci, fen: pos.fen))
        }
        return out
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

// MARK: - The position

// Squares are 0...63: a1 = 0, h1 = 7, a8 = 56. A piece is its colour and its lowercase letter
// (p n b r q k).
private struct ReplayPiece: Equatable {
    let side: Side
    let kind: Character
}

private struct ReplayMove {
    let from: Int
    let to: Int
    let kind: Character  // the moving piece
    var promotion: Character? = nil
    var capture = false
    var enPassant = false
    var castle: Character? = nil  // "k" (O-O) or "q" (O-O-O)

    var uci: String { squareName(from) + squareName(to) + (promotion.map(String.init) ?? "") }
}

private func squareName(_ s: Int) -> String {
    let files = Array("abcdefgh")
    return "\(files[s % 8])\(s / 8 + 1)"
}

private func opposite(_ side: Side) -> Side { side == .white ? .black : .white }

private struct ReplayPosition {
    var board: [ReplayPiece?]
    var turn: Side = .white
    var castling: Set<Character> = ["K", "Q", "k", "q"]
    var ep: Int? = nil  // the square a pawn just skipped over
    var halfmove = 0
    var fullmove = 1

    static let start: ReplayPosition = {
        var board = [ReplayPiece?](repeating: nil, count: 64)
        let back = Array("rnbqkbnr")
        for f in 0..<8 {
            board[f] = ReplayPiece(side: .white, kind: back[f])
            board[8 + f] = ReplayPiece(side: .white, kind: "p")
            board[48 + f] = ReplayPiece(side: .black, kind: "p")
            board[56 + f] = ReplayPiece(side: .black, kind: back[f])
        }
        return ReplayPosition(board: board)
    }()

    private static let knightSteps = [
        (1, 2), (2, 1), (2, -1), (1, -2), (-1, -2), (-2, -1), (-2, 1), (-1, 2),
    ]
    private static let kingSteps = [
        (1, 0), (1, 1), (0, 1), (-1, 1), (-1, 0), (-1, -1), (0, -1), (1, -1),
    ]
    private static let rookDirs = [(1, 0), (-1, 0), (0, 1), (0, -1)]
    private static let bishopDirs = [(1, 1), (1, -1), (-1, 1), (-1, -1)]

    // The square `df` files and `dr` ranks away, if it's on the board.
    private func offset(_ s: Int, _ df: Int, _ dr: Int) -> Int? {
        let f = s % 8 + df
        let r = s / 8 + dr
        return (0..<8).contains(f) && (0..<8).contains(r) ? r * 8 + f : nil
    }

    // MARK: Attacks

    // Whether `by` attacks square `s` (for check and for castling through attacked squares).
    func attacked(_ s: Int, by: Side) -> Bool {
        let has = { (sq: Int?, kinds: String) -> Bool in
            guard let sq, let p = board[sq] else { return false }
            return p.side == by && kinds.contains(p.kind)
        }
        // A pawn attacks diagonally forward, so look diagonally back from `s`.
        let back = by == .white ? -1 : 1
        if has(offset(s, -1, back), "p") || has(offset(s, 1, back), "p") { return true }
        for (df, dr) in Self.knightSteps where has(offset(s, df, dr), "n") { return true }
        for (df, dr) in Self.kingSteps where has(offset(s, df, dr), "k") { return true }
        for (dirs, kinds) in [(Self.rookDirs, "rq"), (Self.bishopDirs, "bq")] {
            for (df, dr) in dirs {
                var at = offset(s, df, dr)
                while let sq = at {
                    if board[sq] != nil {
                        if has(sq, kinds) { return true }
                        break
                    }
                    at = offset(sq, df, dr)
                }
            }
        }
        return false
    }

    func king(_ side: Side) -> Int? {
        board.firstIndex { $0 == ReplayPiece(side: side, kind: "k") }
    }

    // MARK: Moves

    // Every move the side to move could make if its king's safety didn't matter, except
    // castling, which already checks the squares the king crosses.
    func pseudoMoves() -> [ReplayMove] {
        var out: [ReplayMove] = []
        let us = turn
        for from in 0..<64 {
            guard let p = board[from], p.side == us else { continue }
            switch p.kind {
            case "p": pawnMoves(from, into: &out)
            case "n": steps(from, "n", Self.knightSteps, into: &out)
            case "k":
                steps(from, "k", Self.kingSteps, into: &out)
                castles(from, into: &out)
            case "b": slides(from, "b", Self.bishopDirs, into: &out)
            case "r": slides(from, "r", Self.rookDirs, into: &out)
            case "q": slides(from, "q", Self.rookDirs + Self.bishopDirs, into: &out)
            default: break
            }
        }
        return out
    }

    private func pawnMoves(_ from: Int, into out: inout [ReplayMove]) {
        let dir = turn == .white ? 1 : -1
        let startRank = turn == .white ? 1 : 6
        let lastRank = turn == .white ? 7 : 0
        // A pawn reaching the last rank becomes one of four pieces (chess.js's order).
        func add(_ to: Int, capture: Bool, enPassant: Bool = false) {
            if to / 8 == lastRank {
                for promo in "qrbn" {
                    out.append(
                        ReplayMove(
                            from: from, to: to, kind: "p", promotion: promo, capture: capture))
                }
            } else {
                out.append(
                    ReplayMove(
                        from: from, to: to, kind: "p", capture: capture, enPassant: enPassant))
            }
        }
        if let one = offset(from, 0, dir), board[one] == nil {
            add(one, capture: false)
            if from / 8 == startRank, let two = offset(from, 0, 2 * dir), board[two] == nil {
                add(two, capture: false)
            }
        }
        for df in [-1, 1] {
            guard let to = offset(from, df, dir) else { continue }
            if let victim = board[to], victim.side != turn {
                add(to, capture: true)
            } else if to == ep {
                add(to, capture: true, enPassant: true)
            }
        }
    }

    private func steps(
        _ from: Int, _ kind: Character, _ deltas: [(Int, Int)], into out: inout [ReplayMove]
    ) {
        for (df, dr) in deltas {
            guard let to = offset(from, df, dr) else { continue }
            if let p = board[to] {
                if p.side != turn {
                    out.append(ReplayMove(from: from, to: to, kind: kind, capture: true))
                }
            } else {
                out.append(ReplayMove(from: from, to: to, kind: kind))
            }
        }
    }

    private func slides(
        _ from: Int, _ kind: Character, _ dirs: [(Int, Int)], into out: inout [ReplayMove]
    ) {
        for (df, dr) in dirs {
            var at = offset(from, df, dr)
            while let to = at {
                if let p = board[to] {
                    if p.side != turn {
                        out.append(ReplayMove(from: from, to: to, kind: kind, capture: true))
                    }
                    break
                }
                out.append(ReplayMove(from: from, to: to, kind: kind))
                at = offset(to, df, dr)
            }
        }
    }

    // Castling as chess.js allows it: the right is still there (lost when the king or that rook
    // moves, or the rook is captured), the squares between are empty, and the king isn't in
    // check and doesn't cross or land on an attacked square.
    private func castles(_ from: Int, into out: inout [ReplayMove]) {
        let home = turn == .white ? 4 : 60
        guard from == home else { return }
        let them = opposite(turn)
        let (kRight, qRight): (Character, Character) = turn == .white ? ("K", "Q") : ("k", "q")
        if castling.contains(kRight), board[home + 1] == nil, board[home + 2] == nil,
            !attacked(home, by: them), !attacked(home + 1, by: them), !attacked(home + 2, by: them)
        {
            out.append(ReplayMove(from: home, to: home + 2, kind: "k", castle: "k"))
        }
        if castling.contains(qRight), board[home - 1] == nil, board[home - 2] == nil,
            board[home - 3] == nil,
            !attacked(home, by: them), !attacked(home - 1, by: them), !attacked(home - 2, by: them)
        {
            out.append(ReplayMove(from: home, to: home - 2, kind: "k", castle: "q"))
        }
    }

    // The moves that don't leave the mover's own king in check (pins included).
    func legalMoves() -> [ReplayMove] {
        let us = turn
        return pseudoMoves().filter { m in
            let next = applying(m)
            guard let k = next.king(us) else { return false }
            return !next.attacked(k, by: opposite(us))
        }
    }

    func applying(_ m: ReplayMove) -> ReplayPosition {
        var next = self
        let us = turn
        let moving = board[m.from]
        next.board[m.to] = m.promotion.map { ReplayPiece(side: us, kind: $0) } ?? moving
        next.board[m.from] = nil
        if m.enPassant {
            // The captured pawn stands beside the mover, on the square behind the target.
            next.board[m.to + (us == .white ? -8 : 8)] = nil
        }
        if let side = m.castle {
            // The rook jumps to the square the king crossed.
            let (rookFrom, rookTo) =
                side == "k" ? (m.from + 3, m.from + 1) : (m.from - 4, m.from - 1)
            next.board[rookTo] = next.board[rookFrom]
            next.board[rookFrom] = nil
        }
        // Castling rights: a king move loses both, a rook leaving its corner loses that side, a
        // rook captured in its corner loses the opponent's.
        let corners: [Int: Character] = [0: "Q", 7: "K", 56: "q", 63: "k"]
        if m.kind == "k" { next.castling.subtract(us == .white ? ["K", "Q"] : ["k", "q"]) }
        if let right = corners[m.from] { next.castling.remove(right) }
        if let right = corners[m.to] { next.castling.remove(right) }

        next.ep = m.kind == "p" && abs(m.to - m.from) == 16 ? (m.from + m.to) / 2 : nil
        next.halfmove = m.kind == "p" || m.capture ? 0 : halfmove + 1
        if us == .black { next.fullmove += 1 }
        next.turn = opposite(us)
        return next
    }

    // MARK: SAN

    // The move's canonical SAN as chess.js writes it, with "=" and check signs left out (the
    // form both sides are compared in): "O-O", "Nbd2", "R1e2", "Qh4e1", "exd5", "e8Q".
    func sanKey(_ m: ReplayMove, among legal: [ReplayMove]) -> String {
        if let side = m.castle { return side == "k" ? "O-O" : "O-O-O" }
        var out = ""
        if m.kind == "p" {
            if m.capture { out += String(squareName(m.from).prefix(1)) + "x" }
            out += squareName(m.to)
            if let promo = m.promotion { out += promo.uppercased() }
            return out
        }
        out += m.kind.uppercased() + disambiguator(m, among: legal)
        if m.capture { out += "x" }
        return out + squareName(m.to)
    }

    // chess.js's getDisambiguator: when another piece of the same kind can also reach the
    // square, add the file; the rank if they share the file; the whole square if one shares the
    // file and another the rank.
    private func disambiguator(_ m: ReplayMove, among legal: [ReplayMove]) -> String {
        var ambiguities = 0
        var sameRank = 0
        var sameFile = 0
        for o in legal where o.kind == m.kind && o.from != m.from && o.to == m.to {
            ambiguities += 1
            if o.from / 8 == m.from / 8 { sameRank += 1 }
            if o.from % 8 == m.from % 8 { sameFile += 1 }
        }
        guard ambiguities > 0 else { return "" }
        let name = squareName(m.from)
        if sameRank > 0 && sameFile > 0 { return name }
        if sameFile > 0 { return String(name.suffix(1)) }
        return String(name.prefix(1))
    }

    // MARK: FEN

    var fen: String {
        var rows: [String] = []
        for r in stride(from: 7, through: 0, by: -1) {
            var row = ""
            var empty = 0
            for f in 0..<8 {
                guard let p = board[r * 8 + f] else {
                    empty += 1
                    continue
                }
                if empty > 0 { row += "\(empty)" }
                empty = 0
                row += p.side == .white ? p.kind.uppercased() : String(p.kind)
            }
            if empty > 0 { row += "\(empty)" }
            rows.append(row)
        }
        let rights = "KQkq".filter { castling.contains($0) }
        return [
            rows.joined(separator: "/"), turn == .white ? "w" : "b",
            rights.isEmpty ? "-" : rights, ep.map(squareName) ?? "-", "\(halfmove)", "\(fullmove)",
        ].joined(separator: " ")
    }
}
