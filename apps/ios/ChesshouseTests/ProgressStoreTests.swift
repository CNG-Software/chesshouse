// ProgressStore: the file round trip, junk files, change notifications and upcomingDue, on a
// fake clock and a temporary file.
import XCTest

@testable import ChesshouseCore

@MainActor
final class ProgressStoreTests: XCTestCase {
    private var dir: URL!
    private var file: URL { dir.appendingPathComponent("progress.v1.json") }
    private var clock = ISODate.parse("2026-03-01T09:00:00.000Z")!

    private let k1 = "italian-game/main"
    private let k2 = "italian-game/evans"
    private let k3 = "caro-kann-defense/advance"

    override func setUp() async throws {
        dir = FileManager.default.temporaryDirectory
            .appendingPathComponent("progress-tests-\(UUID().uuidString)")
    }

    override func tearDown() async throws {
        try? FileManager.default.removeItem(at: dir)
    }

    private func store() -> ProgressStore {
        ProgressStore(fileURL: file, now: { [unowned self] in self.clock })
    }

    private func advance(_ seconds: TimeInterval) { clock = clock.addingTimeInterval(seconds) }

    private func writeFile(_ text: String) throws {
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        try text.write(to: file, atomically: true, encoding: .utf8)
    }

    func testStartsEmptyWithoutAFile() {
        XCTAssertEqual(store().state, .empty)
    }

    func testRoundTripThroughTheFile() throws {
        let a = store()
        a.markLearned(k1)
        a.recordDrill(
            k1,
            DrillResult(
                mistakes: 1, revealed: 0, missed: [MoveRef(ply: 2, uci: "g1f3", san: "Nf3")]))
        advance(60)
        a.toggleRepertoire("italian-game")
        a.toggleRepertoire("vienna-game")
        a.toggleRepertoire("vienna-game")  // a tombstone
        a.markOpened("italian-game")
        a.recordPractice(
            k1, PracticeResult(missed: [], played: [MoveRef(ply: 2, uci: "g1f3", san: "Nf3")]))

        let b = store()
        XCTAssertEqual(b.state, a.state)
        XCTAssertEqual(b.repertoireSlugs(), ["italian-game"])
        XCTAssertTrue(b.inRepertoire("italian-game"))
        XCTAssertFalse(b.inRepertoire("vienna-game"))
        XCTAssertEqual(b.state.repertoire?["vienna-game"]?.on, false)
        XCTAssertEqual(b.troubleSpots().first?.mark.clean, 1)
        XCTAssertEqual(b.state.lastOpened?.slug, "italian-game")
    }

    // The file is the web's JSON: a line always has learnedAt, card and lastDrill (null when
    // empty), and dates are ISO strings with milliseconds.
    func testTheFileIsTheWebsJSON() throws {
        let s = store()
        s.markLearned(k1)
        let obj = try XCTUnwrap(
            JSONSerialization.jsonObject(with: Data(contentsOf: file)) as? [String: Any])
        XCTAssertEqual(obj["version"] as? Int, 1)
        let line = try XCTUnwrap((obj["lines"] as? [String: Any])?[k1] as? [String: Any])
        XCTAssertEqual(line["learnedAt"] as? String, "2026-03-01T09:00:00.000Z")
        XCTAssertTrue(line["card"] is NSNull)
        XCTAssertTrue(line["lastDrill"] is NSNull)
        XCTAssertNil(line["trouble"])
        XCTAssertNil(obj["repertoire"])
    }

    func testJunkOrUnknownVersionFilesStartFresh() throws {
        for junk in [
            "{not json", "", "null", "[1,2]", #"{"version":2,"lines":{}}"#,
            #"{"version":"1","lines":{}}"#,
        ] {
            try writeFile(junk)
            let s = store()
            XCTAssertEqual(s.state, .empty, junk)
            // The next write replaces the junk with a good file.
            s.markLearned(k1)
            XCTAssertEqual(store().state.lines[k1]?.learnedAt, "2026-03-01T09:00:00.000Z", junk)
        }
    }

    func testAGoodWebFileLoads() throws {
        try writeFile(
            #"{"version":1,"lines":{"italian-game/main":{"learnedAt":"2026-01-01T09:10:00.000Z","card":null,"lastDrill":null}},"repertoire":{"italian-game":{"on":true,"at":"2026-01-01T09:10:00.000Z"}}}"#
        )
        let s = store()
        XCTAssertEqual(s.state.lines[k1]?.learnedAt, "2026-01-01T09:10:00.000Z")
        XCTAssertEqual(s.status(k1), .new)
        XCTAssertEqual(s.repertoireSlugs(), ["italian-game"])
    }

    func testOnLocalChangeReportsWhatChanged() {
        let s = store()
        var calls: [([String], Bool)] = []
        s.onLocalChange = { calls.append(($0, $1)) }
        s.recordDrill(k1, DrillResult(mistakes: 0, revealed: 0))
        s.markOpened("italian-game")
        s.toggleRepertoire("italian-game")
        s.markLearned(k2)
        // Nothing to update: no keys change.
        s.recordPractice(k3, PracticeResult(missed: [], played: []))
        XCTAssertEqual(calls.map(\.0), [[k1], [], [], [k2], []])
        XCTAssertEqual(calls.map(\.1), [false, true, true, false, false])
    }

    func testReplaceSavesWithoutPushing() {
        let s = store()
        var pushed = 0
        s.onLocalChange = { _, _ in pushed += 1 }
        var next = ProgressState.empty
        next.lastOpened = LastOpened(slug: "vienna-game", at: "2026-01-01T09:10:00.000Z")
        s.replace(next)
        XCTAssertEqual(pushed, 0)
        XCTAssertEqual(s.state, next)
        XCTAssertEqual(store().state, next)
    }

    func testResetEmptiesTheFileAndClearsTheAccount() {
        let s = store()
        s.recordDrill(k1, DrillResult(mistakes: 0, revealed: 0))
        s.markOpened("italian-game")
        var cleared = false
        var learner: Bool?
        s.onReset = { cleared = true }
        s.onLocalChange = { learner = $1 }
        s.reset()
        XCTAssertTrue(cleared)
        XCTAssertEqual(learner, true)
        XCTAssertEqual(s.state, .empty)
        XCTAssertEqual(store().state, .empty)
    }

    func testUpcomingDueIsFutureDueDatesSoonestFirst() {
        let s = store()
        XCTAssertEqual(s.upcomingDue(limit: 5), [])
        s.recordDrill(k1, DrillResult(mistakes: 2, revealed: 0))  // Again: due in 1 minute
        s.recordDrill(k2, DrillResult(mistakes: 0, revealed: 0))  // Good: due in 10 minutes
        s.recordDrill(k3, DrillResult(mistakes: 1, revealed: 0))  // Hard: due in 5.5 minutes, as on the web
        s.markLearned("vienna-game/main")  // never drilled: no due date
        let t0 = clock
        XCTAssertEqual(
            s.upcomingDue(limit: 5),
            [t0.addingTimeInterval(60), t0.addingTimeInterval(330), t0.addingTimeInterval(600)])
        XCTAssertEqual(s.upcomingDue(limit: 2).count, 2)
        XCTAssertEqual(s.upcomingDue(limit: 0), [])
        // A line due now (or overdue) is not upcoming; it is in the due queue instead.
        advance(60)
        XCTAssertEqual(
            s.upcomingDue(limit: 5), [t0.addingTimeInterval(330), t0.addingTimeInterval(600)])
        XCTAssertEqual(s.dueKeys(), [k1])
        advance(3600)
        XCTAssertEqual(s.upcomingDue(limit: 5), [])
        XCTAssertEqual(s.dueKeys(), [k1, k3, k2])
    }

    func testDropTroubleLeavesATombstone() {
        let s = store()
        s.recordDrill(
            k1,
            DrillResult(
                mistakes: 1, revealed: 0, missed: [MoveRef(ply: 4, uci: "f1c4", san: "Bc4")]))
        advance(60)
        s.dropTrouble(k1, ply: 4)
        XCTAssertEqual(s.troubleSpots(), [])
        XCTAssertEqual(s.state.lines[k1]?.trouble?.spots, [:])
        XCTAssertEqual(s.state.lines[k1]?.trouble?.at, ISODate.string(clock))
    }

    // An old ts-fsrs card (elapsed_days present, learning_steps missing) still schedules, and
    // elapsed_days is carried through as ts-fsrs 6 does.
    func testOldCardsAreKept() throws {
        try writeFile(
            #"{"version":1,"lines":{"italian-game/main":{"learnedAt":"2026-01-01T09:00:00.000Z","card":{"due":"2026-01-03T09:00:00.000Z","stability":2.3065,"difficulty":2.11121424,"elapsed_days":5,"scheduled_days":2,"reps":2,"lapses":0,"state":2,"last_review":"2026-01-01T09:00:00.000Z"},"lastDrill":{"at":"2026-01-01T09:00:00.000Z","mistakes":0,"revealed":0}}}}"#
        )
        let s = store()
        XCTAssertEqual(s.state.lines[k1]?.card?.learning_steps, 0)
        s.recordDrill(k1, DrillResult(mistakes: 0, revealed: 0))
        XCTAssertEqual(s.state.lines[k1]?.card?.elapsed_days, 5)
        XCTAssertEqual(s.state.lines[k1]?.card?.reps, 3)
    }
}
