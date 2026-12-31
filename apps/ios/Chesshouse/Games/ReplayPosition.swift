// A chess position and its rules: the moves, check, SAN and FEN that the game viewer
// (GameReplay.swift) and the free Analysis board (Analysis/BoardPosition.swift) share. chess.js is
// the REFERENCE; GameReplayVectorTests and BoardPositionTests prove this file equal to it. Lessons
// never use it: they check `step.legal`, computed by the content build. Speed matters: naming a
// learner's games replays thousands of them. Pure Foundation, Linux-safe.
import Foundation

// Squares are 0...63: a1 = 0, h1 = 7, a8 = 56. A piece is its colour and its lowercase letter
// (p n b r q k).
struct ReplayPiece: Equatable, Sendable {
    let side: Side
    let kind: Character
}

struct ReplayMove {
    let from: Int
    let to: Int
    let kind: Character  // the moving piece
    var promotion: Character? = nil
    var capture = false
    var enPassant = false
    var castle: Character? = nil  // "k" (O-O) or "q" (O-O-O)

    var uci: String { squareName(from) + squareName(to) + (promotion.map(String.init) ?? "") }
}

// "a1" … "h8", built once: SAN and UCI ask for square names constantly.
private let squareNames: [String] = (0..<64).map { s in
    "\(Array("abcdefgh")[s % 8])\(s / 8 + 1)"
}

func squareName(_ s: Int) -> String { squareNames[s] }

// The rook corners and the castling right each one holds.
private let cornerRights: [Int: Character] = [0: "Q", 7: "K", 56: "q", 63: "k"]

func opposite(_ side: Side) -> Side { side == .white ? .black : .white }

struct ReplayPosition: Equatable, Sendable {
    var board: [ReplayPiece?]
    // Where the kings stand, kept by applying(), so a check test needs no board scan.
    // nil only on a board being set up without one.
    var whiteKing: Int? = 4
    var blackKing: Int? = 60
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
        side == .white ? whiteKing : blackKing
    }

    // A side without a king is never in check, as in chess.js.
    func inCheck(_ side: Side) -> Bool {
        king(side).map { attacked($0, by: opposite(side)) } ?? false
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
        pseudoMoves().filter(isLegal)
    }

    // Whether a move (from pseudoMoves) keeps the mover's own king out of check.
    func isLegal(_ m: ReplayMove) -> Bool {
        !applying(m).inCheck(turn)
    }

    // The legal move a recorded SAN names, or nil (unreadable, illegal or ambiguous).
    func move(san: String) -> ReplayMove? {
        // chess.js reads "--" as a null move; a recorded game never has one.
        if san == "--" { return nil }
        let want = GameReplay.stripped(san)
        // Only a move landing on a square the SAN names can match it, and SAN's disambiguation
        // only looks at moves of the same piece to the same square, so the legality check (the
        // costly part) is needed for those alone. Games are named by replaying thousands of them.
        let castle = want == "O-O" || want == "O-O-O"
        let legal = pseudoMoves().filter { m in
            (m.castle != nil ? castle : want.contains(squareName(m.to))) && isLegal(m)
        }
        let found = legal.filter { sanKey($0, among: legal) == want }
        guard found.count == 1 else { return nil }
        return found.first
    }

    // The legal move a Lichess UCI names, or nil. Only lowercase "e2e4" / "e7e8q", like
    // cloud-eval.ts's UCI pattern. A king on e1/e8 moving onto its own rook on the a- or h-file
    // is castling written the Lichess way (e1h1 -> e1g1, e1a1 -> e1c1, e8 likewise). The
    // promotion letter must match exactly: a pawn reaching the last rank without one, or a
    // stray letter on any other move, is unplayable (chess.js refuses the first, and
    // normaliseLine refuses the second because the move doesn't come back as asked).
    func move(uci raw: String) -> ReplayMove? {
        let c = Array(raw)
        guard c.count == 4 || c.count == 5,
            let from = Self.square(c[0], c[1]), var to = Self.square(c[2], c[3])
        else { return nil }
        var promotion: Character? = nil
        if c.count == 5 {
            guard "qrbn".contains(c[4]) else { return nil }
            promotion = c[4]
        }
        if promotion == nil, from == 4 || from == 60, to == from + 3 || to == from - 4 {
            let side: Side = from == 4 ? .white : .black
            if board[from] == ReplayPiece(side: side, kind: "k"),
                board[to] == ReplayPiece(side: side, kind: "r")
            {
                to = to > from ? from + 2 : from - 2
            }
        }
        return legalMoves().first { $0.from == from && $0.to == to && $0.promotion == promotion }
    }

    private static func square(_ file: Character, _ rank: Character) -> Int? {
        guard let f = "abcdefgh".firstIndex(of: file), let r = "12345678".firstIndex(of: rank)
        else { return nil }
        return "12345678".distance(from: "12345678".startIndex, to: r) * 8
            + "abcdefgh".distance(from: "abcdefgh".startIndex, to: f)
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
        if m.kind == "k" {
            next.castling.subtract(us == .white ? ["K", "Q"] : ["k", "q"])
            if us == .white { next.whiteKing = m.to } else { next.blackKing = m.to }
        }
        if let right = cornerRights[m.from] { next.castling.remove(right) }
        if let right = cornerRights[m.to] { next.castling.remove(right) }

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

    // The move's SAN exactly as chess.js writes it (_moveToSan): sanKey with "=" before a
    // promotion and "+" or "#" when it gives check or mate. `next` is the position after it.
    func san(_ m: ReplayMove, among legal: [ReplayMove], next: ReplayPosition) -> String {
        var out = sanKey(m, among: legal)
        if let promo = m.promotion {
            out.removeLast()
            out += "=" + promo.uppercased()
        }
        if next.inCheck(next.turn) {
            out += next.pseudoMoves().contains(where: next.isLegal) ? "+" : "#"
        }
        return out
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

    // The en-passant square as chess.js's fen() writes it: only when a pawn of the side to move
    // can legally take there (a pawn beside the one that just moved, whose capture doesn't leave
    // its own king in check). `ep` itself is kept after every double push; the moves decide.
    var capturableEp: Int? {
        guard let ep else { return nil }
        return pseudoMoves().contains { $0.enPassant && $0.to == ep && isLegal($0) } ? ep : nil
    }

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
            rights.isEmpty ? "-" : rights, capturableEp.map(squareName) ?? "-", "\(halfmove)",
            "\(fullmove)",
        ].joined(separator: " ")
    }
}

extension ReplayPosition {
    // Reads a FEN as chess.js does (load and validateFen), its missing last fields given their
    // usual values, or nil when it isn't well formed. Any number of kings is allowed: a board
    // being set up may have none. Castling rights without their king and rook at home, and an
    // en-passant square with no pawn that has just passed it, are dropped: chess.js drops them
    // at the next move, and would castle with a missing rook until then.
    init?(fen: String) {
        var fields = fen.split(whereSeparator: \.isWhitespace).map(String.init)
        guard (2...6).contains(fields.count) else { return nil }
        fields += ["-", "-", "0", "1"].suffix(6 - fields.count)

        let rows = fields[0].split(separator: "/", omittingEmptySubsequences: false)
        guard rows.count == 8 else { return nil }
        var board = [ReplayPiece?](repeating: nil, count: 64)
        var whiteKing: Int?
        var blackKing: Int?
        for (i, row) in rows.enumerated() {
            var file = 0
            var afterDigit = false
            for c in row {
                if let empty = "12345678".firstIndex(of: c) {
                    guard !afterDigit else { return nil }
                    file += "12345678".distance(from: "12345678".startIndex, to: empty) + 1
                    afterDigit = true
                    continue
                }
                guard file < 8, "PNBRQKpnbrqk".contains(c) else { return nil }
                let square = (7 - i) * 8 + file
                board[square] = ReplayPiece(
                    side: c.isUppercase ? .white : .black, kind: Character(c.lowercased()))
                if c == "K" { whiteKing = square }
                if c == "k" { blackKing = square }
                file += 1
                afterDigit = false
            }
            guard file == 8 else { return nil }
        }

        guard fields[1] == "w" || fields[1] == "b",
            fields[2].allSatisfy({ "KQkq-".contains($0) }),
            let halfmove = Int(fields[4]), halfmove >= 0,
            let fullmove = Int(fields[5]), fullmove > 0
        else { return nil }
        let turn: Side = fields[1] == "w" ? .white : .black
        let castling = Set(
            cornerRights.compactMap { corner, right -> Character? in
                let side: Side = corner < 8 ? .white : .black
                let home = corner < 8 ? 4 : 60
                return fields[2].contains(right)
                    && board[home] == ReplayPiece(side: side, kind: "k")
                    && board[corner] == ReplayPiece(side: side, kind: "r") ? right : nil
            })

        var ep: Int?
        if fields[3] != "-" {
            let name = Array(fields[3])
            // Only the rank behind a pawn of the side that has just moved.
            guard name.count == 2, name[1] == (turn == .white ? "6" : "3"),
                let square = Self.square(name[0], name[1])
            else { return nil }
            let forward = turn == .white ? 8 : -8
            if board[square] == nil, board[square + forward] == nil,
                board[square - forward] == ReplayPiece(side: opposite(turn), kind: "p")
            {
                ep = square
            }
        }
        self.init(
            board: board, whiteKing: whiteKing, blackKing: blackKing, turn: turn,
            castling: castling, ep: ep, halfmove: halfmove, fullmove: fullmove)
    }
}
