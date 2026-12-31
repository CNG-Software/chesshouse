// The free Analysis board's chess rules: a position read from a FEN, its legal moves, and what
// makes a set-up position impossible. The Swift twin of the end of packages/shared/src/chess.ts
// and of apps/web/lib/analysis.ts (chess.js is the REFERENCE); BoardPositionTests proves this
// file equal to them on fixtures/analysis-vectors.json. The rules themselves are the game
// viewer's (Games/ReplayPosition.swift). Pure Foundation, Linux-safe.
import Foundation

struct BoardPosition: Equatable, Sendable {
    static let start = BoardPosition(position: .start)

    private let position: ReplayPosition

    private init(position: ReplayPosition) { self.position = position }

    // Any well-formed FEN, the kings' number aside (a board being set up may lack one); nil
    // otherwise. As in chess.js, missing last fields get their usual values.
    init?(fen: String) {
        guard let position = ReplayPosition(fen: fen) else { return nil }
        self.position = position
    }

    // As chess.js writes it: the en-passant square only when a pawn can legally take there.
    var fen: String { position.fen }
    var epd: String { fen.split(separator: " ").prefix(4).joined(separator: " ") }
    var turn: Side { position.turn }

    // Every legal move ("e2e4", "e7e8q"), sorted. Castling is the king's move ("e1g1").
    func legalUcis() -> [String] { position.legalMoves().map(\.uci).sorted() }

    // Every legal move played, sorted by UCI. Much cheaper than play(uci:) for each of them,
    // which works out all the legal moves every time.
    func replies() -> [ReplayPly] {
        let legal = position.legalMoves()
        return legal.map { ply($0, among: legal, next: position.applying($0)) }
            .sorted { $0.uci < $1.uci }
    }

    // Plays a move, or nil when it's illegal: a pawn reaching the last rank without its new
    // piece, and castling written as the king taking its rook, are refused too.
    func play(uci: String) -> (move: ReplayPly, next: BoardPosition)? {
        let legal = position.legalMoves()
        guard let move = legal.first(where: { $0.uci == uci }) else { return nil }
        let next = position.applying(move)
        return (ply(move, among: legal, next: next), BoardPosition(position: next))
    }

    // Set when the side to move has no move.
    var end: PositionEnd? {
        if position.pseudoMoves().contains(where: position.isLegal) { return nil }
        return position.inCheck(position.turn) ? .checkmate : .stalemate
    }

    private func ply(_ m: ReplayMove, among legal: [ReplayMove], next: ReplayPosition) -> ReplayPly
    {
        ReplayPly(san: position.san(m, among: legal, next: next), uci: m.uci, fen: next.fen)
    }
}

enum PositionEnd { case checkmate, stalemate }

// Why a position can't be played from. The names are chess.ts's; the words are PROBLEM_TEXT in
// apps/web/lib/analysis.ts (the tests compare both).
enum PositionProblem: String, CaseIterable {
    case noWhiteKing, noBlackKing, twoWhiteKings, twoBlackKings
    case endRankPawn  // a pawn on the first or last rank
    case tooManyWhite, tooManyBlack  // more than 8 pawns or 16 pieces
    case kingsTouch, bothInCheck
    case whiteInCheck, blackInCheck  // in check, but it's the other side's move

    var text: String {
        switch self {
        case .noWhiteKing: "White needs a king."
        case .noBlackKing: "Black needs a king."
        case .twoWhiteKings: "White has more than one king."
        case .twoBlackKings: "Black has more than one king."
        case .endRankPawn: "A pawn can't stand on the first or last rank."
        case .tooManyWhite: "White has too many pieces or pawns."
        case .tooManyBlack: "Black has too many pieces or pawns."
        case .kingsTouch: "The kings can't stand next to each other."
        case .bothInCheck: "Both kings are in check."
        case .whiteInCheck: "White is in check, so it must be White's move."
        case .blackInCheck: "Black is in check, so it must be Black's move."
        }
    }
}

enum PositionSetup {
    // The castling rights a placement leaves possible (king and rook at home), in FEN order.
    static func possibleCastling(_ placement: String) -> String {
        let rows = placement.split(separator: "/", omittingEmptySubsequences: false).map(squares)
        let top = rows.first ?? []
        let bottom = rows.count > 7 ? rows[7] : []
        func home(_ row: [Character], _ king: Character, _ rook: Character, _ file: Int) -> Bool {
            row.count == 8 && row[4] == king && row[file] == rook
        }
        return (home(bottom, "K", "R", 7) ? "K" : "") + (home(bottom, "K", "R", 0) ? "Q" : "")
            + (home(top, "k", "r", 7) ? "k" : "") + (home(top, "k", "r", 0) ? "q" : "")
    }

    // The FEN of a set-up position: move 1, no en passant, and of the castling rights asked for
    // ("KQkq", any part of it) only those the pieces allow.
    static func fen(placement: String, turn: Side, castling: String) -> String {
        let rights = possibleCastling(placement).filter { castling.contains($0) }
        return "\(placement) \(turn == .white ? "w" : "b") \(rights.isEmpty ? "-" : rights) - 0 1"
    }

    // The first thing that makes a position impossible, or nil when it can be played from
    // (checkmate and stalemate included: a book may show the end). Expects a well-formed FEN;
    // BoardPosition(fen:) is what refuses any other.
    static func problem(_ fen: String) -> PositionProblem? {
        let placement = fen.split(separator: " ").first ?? ""
        func count(_ pieces: String) -> Int { placement.filter { pieces.contains($0) }.count }
        if count("K") == 0 { return .noWhiteKing }
        if count("k") == 0 { return .noBlackKing }
        if count("K") > 1 { return .twoWhiteKings }
        if count("k") > 1 { return .twoBlackKings }
        let rows = placement.split(separator: "/")
        if [rows.first, rows.last].contains(where: { $0?.lowercased().contains("p") == true }) {
            return .endRankPawn
        }
        if count("P") > 8 || count("KQRBNP") > 16 { return .tooManyWhite }
        if count("p") > 8 || count("kqrbnp") > 16 { return .tooManyBlack }
        guard let position = ReplayPosition(fen: fen), let white = position.king(.white),
            let black = position.king(.black)
        else { return nil }
        if abs(white % 8 - black % 8) < 2 && abs(white / 8 - black / 8) < 2 { return .kingsTouch }
        let whiteInCheck = position.inCheck(.white)
        let blackInCheck = position.inCheck(.black)
        if whiteInCheck && blackInCheck { return .bothInCheck }
        if position.turn == .black && whiteInCheck { return .whiteInCheck }
        if position.turn == .white && blackInCheck { return .blackInCheck }
        return nil
    }

    // A FEN row's eight squares, "1" for an empty one.
    private static func squares(_ row: Substring) -> [Character] {
        row.flatMap { c in
            c.wholeNumberValue.map { [Character](repeating: "1", count: $0) } ?? [c]
        }
    }
}
