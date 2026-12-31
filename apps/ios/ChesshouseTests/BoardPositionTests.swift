// The Analysis board's rules against chess.js: the "moves", "perft" and "setup" cases of
// fixtures/analysis-vectors.json (scripts/gen-analysis-vectors.ts, `pnpm vectors`). Every legal
// move of each position must be there, with chess.js's SAN and the FEN after it, and nothing else.
import XCTest

@testable import ChesshouseCore

final class BoardPositionTests: XCTestCase {
    private struct Reply: Decodable, Equatable {
        let uci: String
        let san: String
        let fen: String
    }
    private struct Moves: Decodable {
        let fen: String
        let epd: String
        let end: String?
        let moves: [Reply]
    }
    private struct Perft: Decodable {
        let fen: String
        let depth: Int
        let count: Int
    }
    private struct Setup: Decodable {
        let placement: String
        let turn: Side
        let castling: String
        let possible: String
        let fen: String
        let problem: String?
    }

    func testLegalMoves() throws {
        for c in try AnalysisVectors.cases("moves", as: Moves.self) {
            let position = try XCTUnwrap(BoardPosition(fen: c.fen), c.fen)
            XCTAssertEqual(position.epd, c.epd)
            XCTAssertEqual(position.end.map { "\($0)" }, c.end, c.fen)
            XCTAssertEqual(position.legalUcis(), c.moves.map(\.uci), c.fen)
            XCTAssertEqual(
                position.replies().map { Reply(uci: $0.uci, san: $0.san, fen: $0.fen) }, c.moves,
                c.fen)
            for m in c.moves {
                let played = try XCTUnwrap(position.play(uci: m.uci), "\(m.uci) in \(c.fen)")
                XCTAssertEqual(played.move, ReplayPly(san: m.san, uci: m.uci, fen: m.fen))
                // A position reached by a move and the same one read from its FEN play alike.
                XCTAssertEqual(played.next.fen, m.fen)
                let read = try XCTUnwrap(BoardPosition(fen: m.fen), m.fen)
                XCTAssertEqual(read.fen, m.fen)
                XCTAssertEqual(read.legalUcis(), played.next.legalUcis(), m.fen)
            }
        }
    }

    // How many positions a number of moves reaches: the standard totals.
    func testPerft() throws {
        func count(_ position: ReplayPosition, _ depth: Int) -> Int {
            let legal = position.legalMoves()
            if depth == 1 { return legal.count }
            return legal.reduce(0) { $0 + count(position.applying($1), depth - 1) }
        }
        for c in try AnalysisVectors.cases("perft", as: Perft.self) {
            let position = try XCTUnwrap(ReplayPosition(fen: c.fen), c.fen)
            XCTAssertEqual(count(position, c.depth), c.count, "\(c.fen), depth \(c.depth)")
        }
    }

    func testSetup() throws {
        for c in try AnalysisVectors.cases("setup", as: Setup.self) {
            XCTAssertEqual(PositionSetup.possibleCastling(c.placement), c.possible, c.placement)
            XCTAssertEqual(
                PositionSetup.fen(placement: c.placement, turn: c.turn, castling: c.castling),
                c.fen)
            XCTAssertEqual(PositionSetup.problem(c.fen)?.rawValue, c.problem, c.fen)
        }
    }

    // The website's words, read from its source.
    func testProblemText() throws {
        let source = try String(
            contentsOf: RepoFiles.root.appendingPathComponent("apps/web/lib/analysis.ts"),
            encoding: .utf8)
        let table = try XCTUnwrap(source.components(separatedBy: "PROBLEM_TEXT").last)
        for problem in PositionProblem.allCases {
            XCTAssertTrue(
                table.contains("\(problem.rawValue): \"\(problem.text)\","), problem.rawValue)
        }
        XCTAssertEqual(
            table.components(separatedBy: ": \"").count - 1, PositionProblem.allCases.count)
    }

    func testRefusesBadFens() {
        let bad = [
            "", "8/8/8/8/8/8/8/8", "8/8/8/8/8/8/8 w - - 0 1", "9/8/8/8/8/8/8/8 w - - 0 1",
            "44/8/8/8/8/8/8/8 w - - 0 1", "7/8/8/8/8/8/8/8 w - - 0 1",
            "x7/8/8/8/8/8/8/8 w - - 0 1", "ppppppppp/8/8/8/8/8/8/8 w - - 0 1",
            "8/8/8/8/8/8/8/8 x - - 0 1", "8/8/8/8/8/8/8/8 w z - 0 1",
            "8/8/8/8/8/8/8/8 w - e3 0 1", "8/8/8/8/8/8/8/8 w - e 0 1",
            "8/8/8/8/8/8/8/8 w - - -1 1", "8/8/8/8/8/8/8/8 w - - 0 0",
            "8/8/8/8/8/8/8/8 w - - 0 1 1",
        ]
        for fen in bad { XCTAssertNil(BoardPosition(fen: fen), fen) }
        XCTAssertEqual(BoardPosition.start.fen, GameReplay.startFen)
        let short = GameReplay.startFen.split(separator: " ").prefix(4).joined(separator: " ")
        XCTAssertEqual(BoardPosition(fen: short), .start)
    }

    // A board being set up may have no king, or several: nothing about it may crash.
    func testBoardsWithoutKings() throws {
        for placement in ["8/8/8/8/8/8/8/8", "3q4/8/8/8/4P3/8/8/8", "k6k/8/8/8/8/8/8/K6K"] {
            for turn in ["w", "b"] {
                let position = try XCTUnwrap(BoardPosition(fen: "\(placement) \(turn) KQkq - 0 1"))
                XCTAssertEqual(position.fen, "\(placement) \(turn) - - 0 1")
                XCTAssertNotNil(PositionSetup.problem(position.fen))
                XCTAssertEqual(position.replies().map(\.uci), position.legalUcis())
                XCTAssertNotEqual(position.end, .checkmate)
            }
        }
    }

    // What the pieces don't bear out is dropped: a right without its rook, an en-passant square
    // no pawn has just passed.
    func testDropsImpossibleRights() {
        XCTAssertEqual(
            BoardPosition(fen: "r3k3/8/8/8/8/8/8/4K2R w KQkq - 3 9")?.fen,
            "r3k3/8/8/8/8/8/8/4K2R w Kq - 3 9")
        XCTAssertEqual(
            BoardPosition(fen: "4k3/8/8/4P3/8/8/8/4K3 w - d6 0 1")?.legalUcis().contains("e5d6"),
            false)
    }

    func testRefusesIncompleteMoves() {
        XCTAssertNil(BoardPosition(fen: "7k/P7/8/8/8/8/8/K7 w - - 0 1")?.play(uci: "a7a8"))
        XCTAssertNil(BoardPosition(fen: "4k3/8/8/8/8/8/8/4K2R w K - 0 1")?.play(uci: "e1h1"))
        XCTAssertNil(BoardPosition.start.play(uci: "e2e4q"))
        XCTAssertNil(BoardPosition.start.play(uci: ""))
    }
}
