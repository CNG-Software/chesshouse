import XCTest

@testable import ChesshouseCore

// ProgressSync against a fake transport: no network, short delays.
private actor FakeTransport: SyncTransport {
    struct Push: Sendable {
        let user: UUID
        let rows: [LineRow]
        let learner: LearnerRow?
    }

    var remote = RemoteProgress(rows: [])
    var pullFailures = 0
    var pushFailures = 0
    var clearFailures = 0
    var pullLatency: Duration = .zero
    var pushLatency: Duration = .zero
    private(set) var pulls = 0
    private(set) var pushes: [Push] = []
    private(set) var cleared: [UUID] = []
    private(set) var clearAttempts = 0
    // "push" and "clear" in the order they completed.
    private(set) var log: [String] = []
    private var active = 0
    private(set) var maxActive = 0

    struct Offline: Error {}

    func set(remote: RemoteProgress) { self.remote = remote }
    func failPulls(_ n: Int) { pullFailures = n }
    func failPushes(_ n: Int) { pushFailures = n }
    func failClears(_ n: Int) { clearFailures = n }
    func slowPulls(_ d: Duration) { pullLatency = d }
    func slowPushes(_ d: Duration) { pushLatency = d }

    func pull(user: UUID) async throws -> RemoteProgress {
        pulls += 1
        if pullLatency > .zero { try? await Task.sleep(for: pullLatency) }
        if pullFailures > 0 {
            pullFailures -= 1
            throw Offline()
        }
        return remote
    }

    // Requests that overlap in time raise maxActive above 1 (the actor is re-entrant across the
    // sleep, like a real network call).
    private func begin() {
        active += 1
        maxActive = max(maxActive, active)
    }
    private func end() { active -= 1 }

    func push(user: UUID, rows: [LineRow], learner: LearnerRow?, at: String) async throws {
        begin()
        defer { end() }
        if pushLatency > .zero { try? await Task.sleep(for: pushLatency) }
        if pushFailures > 0 {
            pushFailures -= 1
            throw Offline()
        }
        pushes.append(Push(user: user, rows: rows, learner: learner))
        log.append("push")
    }

    func clear(user: UUID) async throws {
        begin()
        defer { end() }
        clearAttempts += 1
        if clearFailures > 0 {
            clearFailures -= 1
            throw Offline()
        }
        cleared.append(user)
        log.append("clear")
    }
}

@MainActor final class ProgressSyncTests: XCTestCase {
    private let user = UUID()
    private let t0 = ISODate.parse("2026-06-10T10:00:00.000Z")!
    private var fileURL: URL!

    override func setUp() async throws {
        fileURL = FileManager.default.temporaryDirectory
            .appendingPathComponent("sync-\(UUID().uuidString).json")
    }

    override func tearDown() async throws {
        try? FileManager.default.removeItem(at: fileURL)
    }

    private func make(
        _ transport: FakeTransport, retry: Duration = .milliseconds(60)
    ) -> (ProgressStore, ProgressSync) {
        let store = ProgressStore(fileURL: fileURL, now: { [t0] in t0 })
        let sync = ProgressSync(
            store: store, transport: transport, pushDelay: .milliseconds(40), retryDelay: retry)
        sync.connect()
        return (store, sync)
    }

    private func until(
        _ what: String, timeout: TimeInterval = 3, _ condition: () async -> Bool
    ) async throws {
        let end = Date().addingTimeInterval(timeout)
        while !(await condition()) {
            if Date() > end { return XCTFail("timed out waiting for \(what)") }
            try await Task.sleep(for: .milliseconds(10))
        }
    }

    private func row(_ key: String, learned: String) -> LineRow {
        LineRow(line_key: key, learned_at: learned, card: nil, last_drill: nil, trouble: nil)
    }

    func testSignInPullsMergesAndPushesWhatTheAccountLacks() async throws {
        let fake = FakeTransport()
        await fake.set(
            remote: RemoteProgress(
                rows: [row("italian/main", learned: "2026-06-01T09:00:00.000Z")],
                lastOpened: nil, repertoire: nil))
        let (store, sync) = make(fake)
        store.markLearned("london/main")
        store.toggleRepertoire("london")

        sync.userChanged(user)
        try await until("the first push") { await fake.pushes.count == 1 }

        XCTAssertNotNil(store.state.lines["italian/main"], "remote line merged in")
        XCTAssertNotNil(store.state.lines["london/main"], "local line kept")
        let push = await fake.pushes[0]
        XCTAssertEqual(push.user, user)
        // Only what the account doesn't have: the remote line is already there.
        XCTAssertEqual(push.rows.map(\.line_key), ["london/main"])
        XCTAssertEqual(push.learner?.repertoire["london"]?.on, true)
    }

    func testLocalChangesAreBatched() async throws {
        let fake = FakeTransport()
        let (store, sync) = make(fake)
        sync.userChanged(user)
        try await until("the pull") { await fake.pulls == 1 }
        try await Task.sleep(for: .milliseconds(30))

        store.markLearned("a/one")
        store.markLearned("a/two")
        store.markLearned("a/three")
        try await until("a push") { await fake.pushes.count >= 1 }
        try await Task.sleep(for: .milliseconds(100))

        let pushes = await fake.pushes
        XCTAssertEqual(pushes.count, 1, "three quick changes, one request")
        XCTAssertEqual(pushes[0].rows.map(\.line_key), ["a/one", "a/three", "a/two"])
        XCTAssertNil(pushes[0].learner)
    }

    func testFailedPushIsRetried() async throws {
        let fake = FakeTransport()
        let (store, sync) = make(fake)
        sync.userChanged(user)
        try await until("the pull") { await fake.pulls == 1 }
        try await Task.sleep(for: .milliseconds(30))

        await fake.failPushes(2)
        store.markLearned("a/one")
        try await until("the retried push") { await fake.pushes.count == 1 }
        let push = await fake.pushes[0]
        XCTAssertEqual(push.rows.map(\.line_key), ["a/one"])
    }

    func testFailedPullIsRetriedAndChangesWaitForIt() async throws {
        let fake = FakeTransport()
        await fake.failPulls(1)
        // A long enough retry that the check below can't race it on a busy machine.
        let (store, sync) = make(fake, retry: .milliseconds(500))
        sync.userChanged(user)
        try await until("the failed pull") { await fake.pulls == 1 }
        // Made before the merge: held back until the pull succeeds, then pushed.
        store.markLearned("a/one")
        try await Task.sleep(for: .milliseconds(150))
        let early = await fake.pushes.count
        XCTAssertEqual(early, 0)

        try await until("the retried pull and push") { await fake.pushes.count == 1 }
        let pulls = await fake.pulls
        XCTAssertEqual(pulls, 2)
        let push = await fake.pushes[0]
        XCTAssertEqual(push.rows.map(\.line_key), ["a/one"])
    }

    func testNetworkReturnRetriesAtOnce() async throws {
        let fake = FakeTransport()
        await fake.failPulls(1)
        let store = ProgressStore(fileURL: fileURL, now: { [t0] in t0 })
        let sync = ProgressSync(
            store: store, transport: fake, pushDelay: .milliseconds(40),
            retryDelay: .seconds(60))
        sync.connect()
        sync.userChanged(user)
        try await until("the failed pull") { await fake.pulls == 1 }
        try await Task.sleep(for: .milliseconds(20))
        sync.networkReturned()
        try await until("the pull after the network returned", timeout: 1) {
            await fake.pulls == 2
        }
    }

    func testGuestNeverPushes() async throws {
        let fake = FakeTransport()
        let (store, _) = make(fake)
        store.markLearned("a/one")
        try await Task.sleep(for: .milliseconds(120))
        let pulls = await fake.pulls
        let pushes = await fake.pushes.count
        XCTAssertEqual(pulls, 0)
        XCTAssertEqual(pushes, 0)
    }

    func testSignOutDropsPendingChanges() async throws {
        let fake = FakeTransport()
        let (store, sync) = make(fake)
        sync.userChanged(user)
        try await until("the pull") { await fake.pulls == 1 }
        try await Task.sleep(for: .milliseconds(30))
        store.markLearned("a/one")
        sync.userChanged(nil)
        try await Task.sleep(for: .milliseconds(120))
        let pushes = await fake.pushes.count
        XCTAssertEqual(pushes, 0)
    }

    func testResetClearsTheAccount() async throws {
        let fake = FakeTransport()
        let (store, sync) = make(fake)
        sync.userChanged(user)
        try await until("the pull") { await fake.pulls == 1 }
        try await Task.sleep(for: .milliseconds(30))
        store.markLearned("a/one")
        store.reset()
        try await until("the clear") { await fake.cleared == [self.user] }
        try await Task.sleep(for: .milliseconds(100))
        let pushes = await fake.pushes.count
        XCTAssertEqual(pushes, 0, "the reset dropped the queued push")
    }

    func testResetDuringThePullSkipsTheMergeAndClears() async throws {
        let fake = FakeTransport()
        await fake.set(
            remote: RemoteProgress(
                rows: [row("italian/main", learned: "2026-06-01T09:00:00.000Z")],
                lastOpened: nil, repertoire: nil))
        await fake.slowPulls(.milliseconds(150))
        let (store, sync) = make(fake)
        store.markLearned("london/main")

        sync.userChanged(user)
        try await until("the pull to start") { await fake.pulls == 1 }
        store.reset()  // while the pull is still out
        store.markLearned("caro/main")  // a change after starting over

        try await until("the clear and the push") { await fake.log == ["clear", "push"] }
        XCTAssertNil(store.state.lines["italian/main"], "the account's old rows aren't merged back")
        XCTAssertNil(store.state.lines["london/main"])
        XCTAssertNotNil(store.state.lines["caro/main"])
        let pushes = await fake.pushes
        XCTAssertEqual(pushes.map { $0.rows.map(\.line_key) }, [["caro/main"]])
    }

    func testFailedClearIsRetriedBeforeAnyPush() async throws {
        let fake = FakeTransport()
        let (store, sync) = make(fake)
        sync.userChanged(user)
        try await until("the pull") { await fake.pulls == 1 }
        try await Task.sleep(for: .milliseconds(30))

        await fake.failClears(2)
        store.reset()
        store.markLearned("a/one")
        try await until("the clear and the push") { await fake.log == ["clear", "push"] }
        let attempts = await fake.clearAttempts
        XCTAssertEqual(attempts, 3)
    }

    func testNetworkReturnRetriesAFailedClear() async throws {
        let fake = FakeTransport()
        let store = ProgressStore(fileURL: fileURL, now: { [t0] in t0 })
        let sync = ProgressSync(
            store: store, transport: fake, pushDelay: .milliseconds(40),
            retryDelay: .seconds(60))
        sync.connect()
        sync.userChanged(user)
        try await until("the pull") { await fake.pulls == 1 }
        try await Task.sleep(for: .milliseconds(30))
        await fake.failClears(1)
        store.reset()
        try await until("the failed clear") { await fake.clearAttempts == 1 }
        try await Task.sleep(for: .milliseconds(20))
        sync.networkReturned()
        try await until("the clear after the network returned", timeout: 1) {
            await fake.cleared == [self.user]
        }
    }

    func testPushesNeverOverlap() async throws {
        let fake = FakeTransport()
        await fake.slowPushes(.milliseconds(200))
        let (store, sync) = make(fake)
        sync.userChanged(user)
        try await until("the pull") { await fake.pulls == 1 }
        try await Task.sleep(for: .milliseconds(30))

        store.markLearned("a/one")
        try await Task.sleep(for: .milliseconds(80))  // the first push is now in flight
        store.markLearned("a/two")
        try await until("both pushes") { await fake.pushes.count == 2 }

        let maxActive = await fake.maxActive
        XCTAssertEqual(maxActive, 1, "one request at a time")
        let pushes = await fake.pushes
        XCTAssertEqual(pushes.map { $0.rows.map(\.line_key) }, [["a/one"], ["a/two"]])
    }

    func testResetWaitsForAPushInFlight() async throws {
        let fake = FakeTransport()
        await fake.slowPushes(.milliseconds(200))
        let (store, sync) = make(fake)
        sync.userChanged(user)
        try await until("the pull") { await fake.pulls == 1 }
        try await Task.sleep(for: .milliseconds(30))

        store.markLearned("a/one")
        try await Task.sleep(for: .milliseconds(80))
        store.reset()
        try await until("the push, then the clear") { await fake.log == ["push", "clear"] }
        let maxActive = await fake.maxActive
        XCTAssertEqual(maxActive, 1)
    }
}

// The request bodies, as the web writes them (progress-sync.ts) and the tables expect.
final class SyncWireTests: XCTestCase {
    private func json(_ v: some Encodable) throws -> [String: Any] {
        let data = try JSONEncoder().encode(v)
        return try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
    }

    func testLineUpsertCarriesEveryColumnWithNulls() throws {
        let row = LineRow(
            line_key: "italian/main", learned_at: "2026-06-01T09:00:00.000Z", card: nil,
            last_drill: nil, trouble: nil)
        let body = try json(
            SyncRows.LineUpsert(
                row: row, user_id: "abc", updated_at: "2026-06-10T10:00:00.000Z"))
        XCTAssertEqual(
            Set(body.keys),
            ["user_id", "line_key", "learned_at", "card", "last_drill", "trouble", "updated_at"])
        XCTAssertEqual(body["user_id"] as? String, "abc")
        XCTAssertEqual(body["line_key"] as? String, "italian/main")
        XCTAssertTrue(body["card"] is NSNull)
        XCTAssertTrue(body["trouble"] is NSNull)
    }

    func testLearnerUpsertWritesAnObjectRepertoire() throws {
        let body = try json(
            SyncRows.LearnerUpsert(
                user_id: "abc", last_opened: nil,
                repertoire: ["london": RepertoireMark(on: true, at: "2026-06-10T10:00:00.000Z")],
                updated_at: "2026-06-10T10:00:00.000Z"))
        // No Chess.com link: no `chesscom` key at all, so the upsert can't write null over one.
        XCTAssertEqual(Set(body.keys), ["user_id", "last_opened", "repertoire", "updated_at"])
        XCTAssertTrue(body["last_opened"] is NSNull)
        let marks = try XCTUnwrap(body["repertoire"] as? [String: Any])
        XCTAssertEqual((marks["london"] as? [String: Any])?["on"] as? Bool, true)
        let empty = try json(
            SyncRows.LearnerUpsert(
                user_id: "abc", last_opened: nil, repertoire: [:], updated_at: "x"))
        XCTAssertEqual((empty["repertoire"] as? [String: Any])?.count, 0, "{} not null")
    }

    // The Chess.com link goes out as the web writes it: all three keys, null when empty.
    func testLearnerUpsertWritesTheChessComLink() throws {
        let body = try json(
            SyncRows.LearnerUpsert(
                user_id: "abc", last_opened: nil, repertoire: [:],
                chesscom: ChessComLink(
                    username: "bee", at: "2026-12-23T10:00:00.000Z", through: nil, last: "bee"),
                updated_at: "2026-12-23T10:00:00.000Z"))
        let link = try XCTUnwrap(body["chesscom"] as? [String: Any])
        XCTAssertEqual(Set(link.keys), ["username", "at", "through", "last"])
        XCTAssertEqual(link["username"] as? String, "bee")
        XCTAssertTrue(link["through"] is NSNull)
        let learner = try JSONDecoder().decode(
            [SyncRows.LearnerSelect].self,
            from: Data(
                #"[{"last_opened":null,"repertoire":{},"chesscom":{"username":null,"at":"2026-12-23T10:00:00.000Z","through":null}}]"#
                    .utf8))
        XCTAssertEqual(learner.first?.chesscom?["at"]?.string, "2026-12-23T10:00:00.000Z")
    }

    func testPulledRowsDecodeLeniently() throws {
        let raw = """
            [{"line_key":"italian/main","learned_at":null,"card":"junk","last_drill":null,
              "trouble":null},
             {"line_key":"london/main","learned_at":"2026-06-01T09:00:00.000Z","card":null,
              "last_drill":null,"trouble":null}]
            """
        let rows = try JSONDecoder().decode([LineRow].self, from: Data(raw.utf8))
        XCTAssertEqual(rows.map(\.line_key), ["italian/main", "london/main"])
        XCTAssertNil(rows[0].card)
        let learner = try JSONDecoder().decode(
            [SyncRows.LearnerSelect].self,
            from: Data(#"[{"last_opened":null,"repertoire":{}}]"#.utf8))
        XCTAssertEqual(learner.first?.repertoire, .object([:]))
    }
}
