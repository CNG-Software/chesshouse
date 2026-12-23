// RepertoireDrill beyond the parity vectors: which lines are drill targets (every line, sidelines
// too, of the starred openings only), and that pickLine and continuation hand back the target.
import XCTest

@testable import ChesshouseCore

final class RepertoireDrillTests: XCTestCase {
    private typealias F = Fixtures

    private let italian = F.opening(
        "italian-game", name: "Italian Game", side: .white, order: 1,
        lines: [
            F.line("main", moves: ["e2e4", "e7e5", "g1f3", "b8c6", "f1c4"]),
            F.line("early-d5", kind: .sideline, moves: ["e2e4", "d7d5", "e4d5"]),
        ])
    private let ruy = F.opening(
        "ruy-lopez", name: "Ruy Lopez", side: .white, order: 2,
        lines: [F.line("main", moves: ["e2e4", "e7e5", "g1f3", "b8c6", "f1b5"])])
    private let caro = F.opening(
        "caro-kann-defense", name: "Caro-Kann Defense", side: .black, against: .e4, order: 3,
        lines: [F.line("advance", moves: ["e2e4", "c7c6", "d2d4", "d7d5"])])

    private var all: [Opening] { [italian, ruy, caro] }

    func testTargetsAreEveryLineOfTheStarredOpenings() {
        let t = RepertoireDrill.targets(all, starred: ["italian-game", "caro-kann-defense"])
        XCTAssertEqual(
            t.map(\.key),
            ["italian-game/main", "italian-game/early-d5", "caro-kann-defense/advance"])
        XCTAssertEqual(t.map(\.id), t.map(\.key))
        XCTAssertEqual(t[1].line.kind, .sideline)
        XCTAssertEqual(t[1].slug, "italian-game")
        XCTAssertEqual(t[1].openingName, "Italian Game")
        XCTAssertEqual(t[1].side, .white)
        XCTAssertEqual(t[2].side, .black)
        XCTAssertEqual(t[2].line.id, "advance")
    }

    func testNoStarsNoTargets() {
        XCTAssertEqual(RepertoireDrill.targets(all, starred: []), [])
        XCTAssertEqual(RepertoireDrill.targets(all, starred: ["not-an-opening"]), [])
        XCTAssertEqual(RepertoireDrill.targets([], starred: ["italian-game"]), [])
    }

    // On the real lessons, as the app calls it: the stars come from the progress.
    @MainActor
    func testRealLessonsIncludeSidelines() {
        let real = ContentStore(url: RepoFiles.openingsJSON).openings
        var s = ProgressState()
        let now = ISODate.parse("2026-03-01T09:00:00.000Z")!
        s = ProgressRules.withRepertoire(s, "italian-game", on: true, now: now)
        s = ProgressRules.withRepertoire(s, "ruy-lopez", on: true, now: now)
        s = ProgressRules.withRepertoire(s, "ruy-lopez", on: false, now: now)  // unstarred
        let t = RepertoireDrill.targets(real, starred: Set(ProgressRules.repertoireSlugs(s)))
        let italianLines = real.first { $0.slug == "italian-game" }!.lines
        XCTAssertEqual(t.map(\.key), italianLines.map { lineKey("italian-game", $0.id) })
        XCTAssertTrue(t.contains { $0.line.kind == .sideline })
    }

    func testPickLineReturnsTheTarget() {
        let t = RepertoireDrill.targets(all, starred: ["italian-game", "ruy-lopez"])
        let now = ISODate.parse("2026-03-01T09:00:00.000Z")!
        // All new (weight 2 each): rand 0.5 of 6 lands on the second.
        let picked = RepertoireDrill.pickLine(
            t, state: .empty, now: now, rand: { 0.5 }, avoid: nil)
        XCTAssertEqual(picked, t[1])
        let avoided = RepertoireDrill.pickLine(
            t, state: .empty, now: now, rand: { 0 }, avoid: t[0].key)
        XCTAssertEqual(avoided, t[1])
        XCTAssertNil(RepertoireDrill.pickLine([], state: .empty, now: now, rand: { 0 }, avoid: nil))
    }

    func testContinuationReturnsTheTarget() {
        let t = RepertoireDrill.targets(all, starred: ["italian-game", "ruy-lopez"])
        let start = ["e2e4", "e7e5", "g1f3", "b8c6"]
        XCTAssertEqual(
            RepertoireDrill.continuation(t, played: start, uci: "f1b5")?.key, "ruy-lopez/main")
        XCTAssertEqual(
            RepertoireDrill.continuation(t, played: start, uci: "f1c4")?.key, "italian-game/main")
        XCTAssertEqual(
            RepertoireDrill.continuation(t, played: ["e2e4", "d7d5"], uci: "e4d5")?.key,
            "italian-game/early-d5")
        XCTAssertNil(RepertoireDrill.continuation(t, played: start, uci: "d2d4"))
    }
}
