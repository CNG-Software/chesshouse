// PuzzleSync against a fake table: no network, short delays.
import XCTest

@testable import ChesshouseCore

private actor FakePuzzles: PuzzleTransport {
    struct Offline: Error {}

    var rows: [String: JSONValue] = [:]
    var failing = false
    var failingPushes = false
    private(set) var pushAttempts: [Date] = []
    var latency: Duration = .zero
    private(set) var pulls: [String?] = []  // each request's `after`
    private(set) var pushes: [[PuzzleRow]] = []
    private(set) var attempts: [Date] = []
    private(set) var log: [String] = []

    func set(_ list: [PuzzleRow]) throws {
        for r in list {
            rows[r.puzzle_id] = try JSONDecoder().decode(
                JSONValue.self, from: JSONEncoder().encode(r))
        }
    }
    func fail(_ on: Bool) { failing = on }
    func failPushes(_ on: Bool) { failingPushes = on }
    func slow(_ d: Duration) { latency = d }

    private func begin(_ what: String) async throws {
        attempts.append(Date())
        if latency > .zero { try? await Task.sleep(for: latency) }
        if failing { throw Offline() }
        log.append(what)
    }

    func pullPuzzles(user: UUID, after: String?, limit: Int) async throws -> [JSONValue] {
        let found = rows
        pulls.append(after)
        try await begin("pull")
        return Array(
            found.filter { $0.key > (after ?? "") }.sorted { $0.key < $1.key }.map(\.value)
                .prefix(limit))
    }
    func pushPuzzles(user: UUID, rows: [PuzzleRow], at: String) async throws {
        pushAttempts.append(Date())
        if failingPushes { throw Offline() }
        try await begin("push")
        pushes.append(rows)
        try set(rows)
    }
    func clearPuzzles(user: UUID) async throws {
        try await begin("clear")
        rows = [:]
    }
}

private actor FakeLines: SyncTransport {
    private(set) var pushed: [String] = []
    private(set) var cleared = 0
    func pull(user: UUID) async throws -> RemoteProgress { RemoteProgress(rows: []) }
    func push(user: UUID, rows: [LineRow], learner: LearnerRow?, at: String) async throws {
        pushed += rows.map(\.line_key)
    }
    func clear(user: UUID) async throws { cleared += 1 }
}

@MainActor final class PuzzleSyncTests: XCTestCase {
    private let user = UUID()
    private let t0 = ISODate.parse("2026-12-26T10:00:00.000Z")!
    private var fileURL: URL!

    override func setUp() async throws {
        fileURL = FileManager.default.temporaryDirectory
            .appendingPathComponent("puzzles-\(UUID().uuidString).json")
    }
    override func tearDown() async throws { try? FileManager.default.removeItem(at: fileURL) }

    private func make(
        _ puzzles: FakePuzzles, _ lines: FakeLines = FakeLines(),
        retry: Duration = .milliseconds(40)
    ) -> (ProgressStore, ProgressSync) {
        let store = ProgressStore(fileURL: fileURL, now: { [t0] in t0 })
        let sync = ProgressSync(
            store: store, transport: lines, puzzles: puzzles, pushDelay: .milliseconds(30),
            retryDelay: retry)
        sync.connect()
        return (store, sync)
    }

    private func until(
        _ what: String, timeout: TimeInterval = 5, _ condition: () async -> Bool
    ) async throws {
        let end = Date().addingTimeInterval(timeout)
        while !(await condition()) {
            if Date() > end { return XCTFail("timed out waiting for \(what)") }
            try await Task.sleep(for: .milliseconds(10))
        }
    }

    private func ref(_ id: String) -> PuzzleRef { PuzzleRef(id: id, slug: "italian-game") }
    private func row(_ id: String, at: String, due: String? = nil) -> PuzzleRow {
        PuzzleRow(
            puzzle_id: id, slug: "italian-game", solved: due == nil, step: due == nil ? 0 : 1,
            due: due, at: at)
    }

    func testSignInMergesAndPushesOnlyWhatIsNew() async throws {
        let fake = FakePuzzles()
        // As Postgres prints dates. The one this phone already has is the same moment.
        try await fake.set([
            row("remote", at: "2026-12-20T09:00:00+00:00", due: "2026-12-21T09:00:00+00:00"),
            row("same", at: "2026-12-26T10:00:00+00:00"),
        ])
        let (store, sync) = make(fake)
        store.recordPuzzle(ref("same"), clean: true)
        store.recordPuzzle(ref("local"), clean: false)
        sync.userChanged(user)
        try await until("the push") { await fake.pushes.count == 1 }
        try await Task.sleep(for: .milliseconds(100))

        XCTAssertEqual(store.state.puzzles?.keys.sorted(), ["local", "remote", "same"])
        XCTAssertEqual(store.state.puzzles?["remote"]?.due, "2026-12-21T09:00:00.000Z")
        let pushes = await fake.pushes
        XCTAssertEqual(pushes.map { $0.map(\.puzzle_id) }, [["local"]])

        // Signing in again finds nothing to send.
        sync.userChanged(nil)
        sync.userChanged(user)
        try await until("the second pull") { await fake.pulls.count == 2 }
        try await Task.sleep(for: .milliseconds(100))
        let again = await fake.pushes.count
        XCTAssertEqual(again, 1)
    }

    func testReadsEveryPageAndPushesInChunks() async throws {
        let fake = FakePuzzles()
        let ids = (0..<2300).map { String(format: "r%04d", $0) }
        try await fake.set(ids.map { row($0, at: "2026-12-20T09:00:00.000Z") })
        let (store, sync) = make(fake)
        let mine = (0..<1100).map { String(format: "m%04d", $0) }
        var state = ProgressState()
        state.puzzles = Dictionary(
            uniqueKeysWithValues: mine.map {
                (
                    $0,
                    PuzzleMark(
                        slug: "s", at: "2026-12-20T09:00:00.000Z", solved: true, step: 0, due: nil)
                )
            })
        store.replace(state)
        sync.userChanged(user)
        try await until("the pushes") { await fake.pushes.count == 3 }
        let pulls = await fake.pulls
        XCTAssertEqual(pulls, [nil, "r0999", "r1999"])
        XCTAssertEqual(store.state.puzzles?.count, 3400)
        let pushes = await fake.pushes
        XCTAssertEqual(pushes.map(\.count), [500, 500, 100])
        XCTAssertEqual(pushes.joined().map(\.puzzle_id), mine)
    }

    // The table isn't there yet: the lines sync as ever, and the puzzles wait on the phone.
    func testAMissingTableNeverHoldsUpTheLines() async throws {
        let fake = FakePuzzles()
        await fake.fail(true)
        let lines = FakeLines()
        let (store, sync) = make(fake, lines)
        sync.userChanged(user)
        store.recordPuzzle(ref("a"), clean: false)
        store.markLearned("italian/main")
        try await until("the line") { await lines.pushed == ["italian/main"] }
        store.markLearned("london/main")
        try await until("the next line") { await lines.pushed.contains("london/main") }
        XCTAssertNotNil(store.state.puzzles?["a"])
        let none = await fake.pushes.count
        XCTAssertEqual(none, 0)

        // Then the migration lands.
        await fake.fail(false)
        try await until("the puzzle") { await fake.pushes.count == 1 }
    }

    func testRetriesBackOffAndTheNetworkCutsThemShort() async throws {
        let fake = FakePuzzles()
        await fake.fail(true)
        let (store, sync) = make(fake, retry: .milliseconds(200))
        sync.userChanged(user)
        try await until("four attempts") { await fake.attempts.count == 4 }
        let at = await fake.attempts
        let gaps = zip(at.dropFirst(), at).map { $0.timeIntervalSince($1) }
        XCTAssertGreaterThanOrEqual(gaps[0], 0.2)
        XCTAssertGreaterThanOrEqual(gaps[1], 0.4)
        XCTAssertGreaterThanOrEqual(gaps[2], 0.8)

        // The next wait is 1.6 s: a new try doesn't rush it, the network coming back does.
        try await Task.sleep(for: .milliseconds(20))
        store.recordPuzzle(ref("a"), clean: true)
        try await Task.sleep(for: .milliseconds(150))
        let waiting = await fake.attempts.count
        XCTAssertEqual(waiting, 4)
        await fake.fail(false)
        sync.networkReturned()
        try await until("the push", timeout: 1) { await fake.pushes.count == 1 }
    }

    // Reads that work between failing writes don't reset the wait.
    func testFailingPushesAloneBackOffToo() async throws {
        let fake = FakePuzzles()
        await fake.failPushes(true)
        let (store, sync) = make(fake, retry: .milliseconds(150))
        store.recordPuzzle(ref("a"), clean: true)
        sync.userChanged(user)
        try await until("four pushes") { await fake.pushAttempts.count == 4 }
        let at = await fake.pushAttempts
        let gaps = zip(at.dropFirst(), at).map { $0.timeIntervalSince($1) }
        XCTAssertGreaterThanOrEqual(gaps[0], 0.15)
        XCTAssertGreaterThanOrEqual(gaps[1], 0.3)
        XCTAssertGreaterThanOrEqual(gaps[2], 0.6)

        // Once it gets through, the next failure starts from the shortest wait again.
        await fake.failPushes(false)
        sync.networkReturned()
        try await until("the push") { await fake.pushes.count == 1 }
        try await Task.sleep(for: .milliseconds(50))
        await fake.failPushes(true)
        store.recordPuzzle(ref("b"), clean: true)
        try await until("two more tries", timeout: 1.1) { await fake.pushAttempts.count == 7 }
    }

    // The network returns while a request is still out, and that request then fails.
    func testANetworkReturnDuringARequestIsRemembered() async throws {
        let fake = FakePuzzles()
        await fake.fail(true)
        await fake.slow(.milliseconds(150))
        let (_, sync) = make(fake, retry: .seconds(60))
        sync.userChanged(user)
        try await until("the first request") { await fake.attempts.count == 1 }
        sync.networkReturned()
        try await until("the retry", timeout: 2) { await fake.attempts.count == 2 }
        // Once only: the retry failed as well, so now it waits.
        try await Task.sleep(for: .milliseconds(400))
        let attempts = await fake.attempts.count
        XCTAssertEqual(attempts, 2)
    }

    func testAFailedPushIsSentAgainWithNewerTries() async throws {
        let fake = FakePuzzles()
        let (store, sync) = make(fake)
        sync.userChanged(user)
        try await until("the pull") { await fake.log == ["pull"] }
        await fake.fail(true)
        store.recordPuzzle(ref("a"), clean: false)
        try await until("the failed push") { await fake.attempts.count >= 2 }
        store.recordPuzzle(ref("b"), clean: true)
        await fake.fail(false)
        try await until("both") { await Set(fake.rows.keys) == ["a", "b"] }
    }

    // While this phone couldn't push, another device missed the same puzzle later on. The retry
    // reads the account again first, so the newer mark isn't overwritten.
    func testARetriedPushDoesNotOverwriteANewerMark() async throws {
        let fake = FakePuzzles()
        let (store, sync) = make(fake)
        sync.userChanged(user)
        try await until("the pull") { await fake.log == ["pull"] }
        await fake.fail(true)
        store.recordPuzzle(ref("a"), clean: true)
        try await until("the failed push") { await fake.attempts.count >= 2 }
        try await fake.set([
            row("a", at: "2026-12-26T11:00:00.000Z", due: "2026-12-27T11:00:00.000Z")
        ])
        await fake.fail(false)
        try await until("the merge") { store.state.puzzles?["a"]?.step == 1 }
        XCTAssertEqual(store.state.puzzles?["a"]?.solved, true, "this phone's solve is kept")
        try await until("the solve to be sent") {
            await fake.rows["a"]?["solved"] == .bool(true)
        }
        let mark = await ProgressRules.fromPuzzleRows([fake.rows["a"]!])["a"]
        XCTAssertEqual(mark?.at, "2026-12-26T11:00:00.000Z")
        XCTAssertEqual(mark?.due, "2026-12-27T11:00:00.000Z")
    }

    func testStartOverDeletesThePuzzles() async throws {
        let fake = FakePuzzles()
        let lines = FakeLines()
        try await fake.set([row("old", at: "2026-12-20T09:00:00.000Z")])
        await fake.slow(.milliseconds(80))
        let (store, sync) = make(fake, lines)
        sync.userChanged(user)
        try await until("the pull to start") { await fake.pulls.count == 1 }
        store.reset()  // while the pull is still out: its rows must not come back
        store.recordPuzzle(ref("new"), clean: true)
        try await until("the new puzzle") { await Set(fake.rows.keys) == ["new"] }
        XCTAssertEqual(store.state.puzzles?.keys.sorted(), ["new"])
        let log = await fake.log
        XCTAssertEqual(log, ["pull", "clear", "pull", "push"])
        try await until("the lines' delete") { await lines.cleared == 1 }
    }

    func testAGuestNeverSyncs() async throws {
        let fake = FakePuzzles()
        let (store, sync) = make(fake)
        store.recordPuzzle(ref("a"), clean: true)
        sync.networkReturned()
        try await Task.sleep(for: .milliseconds(100))
        let attempts = await fake.attempts.count
        XCTAssertEqual(attempts, 0)
    }

    func testTheUpsertCarriesEveryColumn() throws {
        let data = try JSONEncoder().encode(
            SyncRows.PuzzleUpsert(
                row: row("a", at: "2026-12-26T10:00:00.000Z"), user_id: "abc", updated_at: "x"))
        let body = try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
        XCTAssertEqual(
            Set(body.keys),
            ["user_id", "puzzle_id", "slug", "solved", "step", "due", "at", "updated_at"])
        XCTAssertTrue(body["due"] is NSNull)
    }
}
