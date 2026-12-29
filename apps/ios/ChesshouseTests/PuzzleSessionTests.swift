// One try at a puzzle (Content/PuzzleSession.swift), on a small made-up fixture and then on every
// real puzzle the content build wrote.
import XCTest

@testable import ChesshouseCore

final class PuzzleSessionTests: XCTestCase {
    private func step(
        _ uci: String, _ color: Side, legal: [String]? = nil, mates: [String]? = nil,
        otherMates: [String: OtherMate]? = nil, n: Int = 1
    ) -> PuzzleStep {
        PuzzleStep(
            san: uci, uci: uci, color: color,
            fenBefore: "8/8/8/8/8/8/8/8 \(color == .white ? "w" : "b") - - 0 \(n)",
            fenAfter: "after \(uci)", mates: mates, legal: legal, otherMates: otherMates)
    }

    private func puzzle(_ steps: [PuzzleStep]) -> Puzzle {
        Puzzle(
            id: "p", slug: "s", level: .easy, rating: 900, idea: "", gameUrl: "", steps: steps)
    }

    // White to play: two learner moves, the last a mate with two ways to give it.
    private var twoMoves: Puzzle {
        puzzle([
            step("e7e5", .black, n: 9),
            step("d1h5", .white, legal: ["a2a3", "d1h5"], n: 10),
            step("g7g6", .black, n: 10),
            step(
                "h5f7", .white, legal: ["a2a3", "h5f7", "e7e8q", "e7e8n"],
                mates: ["e7e8q", "h5f7"],
                otherMates: ["e7e8q": OtherMate(san: "e8=Q#", fenAfter: "after e7e8q")], n: 11),
        ])
    }

    func testACleanSolve() {
        var s = PuzzleSession(twoMoves)
        XCTAssertEqual(s.side, .white)
        XCTAssertFalse(s.myTurn, "the opponent's move comes first")
        XCTAssertEqual(s.fen, twoMoves.steps[0].fenBefore)
        XCTAssertNil(s.lastMove)
        XCTAssertEqual(s.play("d1h5"), .ignored, "not before the opponent has moved")
        XCTAssertFalse(s.show())

        XCTAssertEqual(s.reply()?.uci, "e7e5")
        XCTAssertNil(s.reply(), "now it's the learner's turn")
        XCTAssertTrue(s.myTurn)
        XCTAssertFalse(s.underWay)
        XCTAssertEqual(s.play("d1h5"), .right)
        XCTAssertTrue(s.underWay)
        XCTAssertFalse(s.done)
        XCTAssertEqual(s.fen, "after d1h5")
        XCTAssertEqual(s.lastMove, "d1h5")
        XCTAssertEqual(s.reply()?.uci, "g7g6")
        XCTAssertEqual(s.play("h5f7"), .right)
        XCTAssertTrue(s.done)
        XCTAssertTrue(s.clean)
        XCTAssertNil(s.otherMate)
        XCTAssertEqual(s.play("h5f7"), .ignored)
        XCTAssertNil(s.reply())
    }

    func testTheSecondWrongTryShowsTheAnswer() {
        var s = PuzzleSession(twoMoves)
        _ = s.reply()
        XCTAssertEqual(s.play("a2a3"), .wrong(shown: false))
        XCTAssertFalse(s.clean)
        XCTAssertFalse(s.hint)
        XCTAssertEqual(s.play("a2a3"), .wrong(shown: true))
        XCTAssertTrue(s.hint)
        XCTAssertFalse(s.show(), "already shown")
        XCTAssertEqual(s.play("a2a3"), .wrong(shown: false), "shown once only")
        XCTAssertEqual(s.play("d1h5"), .right)
        XCTAssertFalse(s.hint, "the next move starts afresh")
        XCTAssertEqual(s.tries, 0)
        _ = s.reply()
        XCTAssertEqual(s.play("h5f7"), .right)
        XCTAssertTrue(s.done)
        XCTAssertFalse(s.clean, "a slip on any move counts")
    }

    func testShowMe() {
        var s = PuzzleSession(twoMoves)
        _ = s.reply()
        XCTAssertTrue(s.show())
        XCTAssertTrue(s.hint)
        XCTAssertFalse(s.clean)
        XCTAssertEqual(s.play("d1h5"), .right)
        XCTAssertFalse(s.hint)
    }

    func testAnIllegalMoveIsNeitherRightNorWrong() {
        var s = PuzzleSession(twoMoves)
        _ = s.reply()
        XCTAssertEqual(s.play("d1d8"), .ignored)
        XCTAssertTrue(s.clean)
        XCTAssertEqual(s.tries, 0)
    }

    // Any mate on the last step, a promotion included; the wrong piece is a mistake.
    func testAnotherMateIsAccepted() {
        var s = PuzzleSession(twoMoves)
        _ = s.reply()
        _ = s.play("d1h5")
        _ = s.reply()
        XCTAssertEqual(s.play("e7e8n"), .wrong(shown: false))
        XCTAssertEqual(s.play("e7e8q"), .right)
        XCTAssertTrue(s.done)
        XCTAssertEqual(s.otherMate?.move.san, "e8=Q#")
        XCTAssertEqual(s.lastMove, "e7e8q")
        XCTAssertEqual(s.fen, "after e7e8q", "the board shows the learner's own mate")
        XCTAssertEqual(s.solution.last?.san, "h5f7", "the solution stays the puzzle's")
    }

    // `mates` counts on the last step alone.
    func testAMateListedEarlierIsNotAccepted() {
        var s = PuzzleSession(
            puzzle([
                step("a7a6", .black),
                step("b1c3", .white, legal: ["b1c3", "a2a3"], mates: ["a2a3"]),
                step("a6a5", .black),
                step("c3d5", .white, legal: ["c3d5"]),
            ]))
        _ = s.reply()
        XCTAssertEqual(s.play("a2a3"), .wrong(shown: false))
    }

    func testAPromotionMustNameThePiece() {
        var s = PuzzleSession(
            puzzle([
                step("a7a6", .white),
                step("b2b1q", .black, legal: ["b2b1b", "b2b1n", "b2b1q", "b2b1r"]),
            ]))
        XCTAssertEqual(s.side, .black)
        _ = s.reply()
        XCTAssertEqual(s.play("b2b1"), .ignored)
        XCTAssertEqual(s.play("b2b1n"), .wrong(shown: false))
        XCTAssertEqual(s.play("b2b1q"), .right)
        XCTAssertTrue(s.done)
    }

    func testTheSolutionIsNumberedAsInTheGame() {
        XCTAssertEqual(PuzzleSession(twoMoves).spokenSolution, "10. d1h5 g7g6 11. h5f7")
        XCTAssertEqual(
            PuzzleSession(twoMoves).solution.map(\.mine), [true, false, true])
        let black = puzzle([
            step("e4e5", .white, n: 7), step("d6e5", .black, legal: ["d6e5"], n: 7),
            step("f3e5", .white, n: 8), step("d8d1", .black, legal: ["d8d1"], n: 8),
        ])
        XCTAssertEqual(PuzzleSession(black).spokenSolution, "7...d6e5 8. f3e5 d8d1")
        XCTAssertEqual(PuzzleSession(black).number(black.steps[3]), "8...")
        XCTAssertEqual(PuzzleSession(black).number(black.steps[2]), "8.")
    }
}

// The real puzzles (Resources/Generated, from the content build).
final class PuzzleContentTests: XCTestCase {
    private static let all: [String: [Puzzle]] =
        (try? PuzzleLibrary.decode(RepoFiles.puzzlesJSON)) ?? [:]

    func testPuzzlesDecode() throws {
        XCTAssertTrue(
            FileManager.default.fileExists(atPath: RepoFiles.puzzlesJSON.path),
            "puzzles.json is missing: run pnpm --filter @chesshouse/ios generate")
        // Decoded again, so a schema mismatch fails with the decoder's message.
        let all = try PuzzleLibrary.decode(RepoFiles.puzzlesJSON)
        let openings = try JSONDecoder().decode(
            [Opening].self, from: Data(contentsOf: RepoFiles.openingsJSON))
        XCTAssertEqual(Set(all.keys), Set(openings.map(\.slug)))
        let sides = Dictionary(uniqueKeysWithValues: openings.map { ($0.slug, $0.side) })
        for (slug, list) in all {
            XCTAssertEqual(list.count, 30, slug)
            for level in [PuzzleLevel.easy, .medium, .hard] {
                XCTAssertEqual(list.filter { $0.level == level }.count, 10, "\(slug) \(level)")
            }
            for p in list {
                XCTAssertEqual(p.slug, slug, p.id)
                XCTAssertEqual(PuzzleSession(p).side, sides[slug], "\(p.id): the opening's side")
                XCTAssertFalse(p.idea.isEmpty, "\(p.id): no idea")
                XCTAssertEqual(URL(string: p.gameUrl)?.host, "lichess.org", p.id)
            }
        }
        let ids = all.values.joined().map(\.id)
        XCTAssertEqual(Set(ids).count, ids.count, "a puzzle appears twice")
    }

    // Each solution plays through a session, offering only the moves the build listed.
    func testEveryPuzzlePlaysThrough() {
        XCTAssertFalse(Self.all.isEmpty)
        for p in Self.all.values.joined() {
            var s = PuzzleSession(p)
            XCTAssertFalse(s.myTurn, "\(p.id): starts with the learner")
            for (i, step) in p.steps.enumerated() {
                XCTAssertEqual(s.fen, i == 0 ? step.fenBefore : p.steps[i - 1].fenAfter)
                if s.myTurn {
                    XCTAssertTrue(step.legal?.contains(step.uci) == true, "\(p.id) \(step.san)")
                    XCTAssertEqual(s.play(step.uci), .right, "\(p.id) \(step.san)")
                } else {
                    XCTAssertNil(step.legal, "\(p.id): an opponent step has legal moves")
                    XCTAssertEqual(s.reply(), step, p.id)
                }
            }
            XCTAssertTrue(s.done && s.clean, p.id)
            XCTAssertEqual(p.steps.last?.color, s.side, "\(p.id): ends on the opponent")
        }
    }

    // Mates sit on the last step only, include the listed move when it mates, and are legal.
    func testMates() {
        for p in Self.all.values.joined() {
            for step in p.steps.dropLast() { XCTAssertNil(step.mates, p.id) }
            guard let last = p.steps.last else { continue }
            XCTAssertEqual(last.san.hasSuffix("#"), last.mates != nil, p.id)
            guard let mates = last.mates else { continue }
            XCTAssertTrue(mates.contains(last.uci), p.id)
            XCTAssertTrue(Set(mates).isSubset(of: last.legal ?? []), p.id)
        }
    }

    // Every mate but the listed one brings its own notation and position (the app plays no move
    // itself), and a session shows that position.
    func testOtherMates() throws {
        var found = 0
        for p in Self.all.values.joined() {
            for step in p.steps.dropLast() { XCTAssertNil(step.otherMates, p.id) }
            guard let last = p.steps.last else { continue }
            let others = Set(last.mates ?? []).subtracting([last.uci])
            XCTAssertEqual(Set((last.otherMates ?? [:]).keys), others, p.id)
            for (uci, mate) in last.otherMates ?? [:] {
                found += 1
                XCTAssertTrue(mate.san.hasSuffix("#"), "\(p.id) \(uci)")
                XCTAssertNotEqual(mate.fenAfter, last.fenAfter, "\(p.id) \(uci)")
                XCTAssertNotEqual(mate.fenAfter, last.fenBefore, "\(p.id) \(uci)")
                var s = PuzzleSession(p)
                for step in p.steps.dropLast() where s.reply() == nil { _ = s.play(step.uci) }
                XCTAssertEqual(s.play(uci), .right, "\(p.id) \(uci)")
                XCTAssertTrue(s.done && s.clean, p.id)
                XCTAssertEqual(s.fen, mate.fenAfter, "\(p.id) \(uci)")
                XCTAssertEqual(s.lastMove, uci, p.id)
            }
        }
        XCTAssertGreaterThan(found, 0, "no puzzle has a second mate")
    }

    // The small index the app counts with is the same puzzles in the same order.
    func testTheIndexMatches() async throws {
        try XCTSkipUnless(  // testPuzzlesDecode fails then, with what to run
            FileManager.default.fileExists(atPath: RepoFiles.puzzleIdsJSON.path))
        let index = PuzzleIndex(url: RepoFiles.puzzleIdsJSON)
        XCTAssertEqual(index.ids, Self.all.mapValues { $0.map(\.id) })
        guard let slug = index.ids.keys.sorted().first else { return XCTFail("no puzzles") }
        let refs = index.set(slug).ids.prefix(3).map { PuzzleRef(id: $0, slug: slug) }
        let moved = PuzzleRef(id: refs[0].id, slug: "an-older-opening")
        XCTAssertEqual(index.existing([PuzzleRef(id: "gone", slug: slug), moved]), [refs[0]])
        XCTAssertEqual(index.set("no-such-opening").ids, [])
        let library = PuzzleLibrary(url: RepoFiles.puzzlesJSON)
        let got = await library.puzzles(refs.reversed() + [PuzzleRef(id: "gone", slug: slug)])
        XCTAssertEqual(got.map(\.id), refs.reversed().map(\.id), "in order, unknown ones left out")
    }
}
