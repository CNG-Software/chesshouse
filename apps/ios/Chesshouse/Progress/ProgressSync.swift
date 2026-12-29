// Account sync for learner progress, the twin of apps/web/lib/progress-sync.ts. PRIVATE to
// ProgressStore: nothing else reads or writes learner state (non-negotiable 5). The JSON file
// stays the source the UI reads; this mirrors it to Supabase while the learner is signed in.
// On sign-in it pulls the account's rows, merges them with this phone's progress
// (ProgressRules.merge), saves the result on both sides, and from then on pushes each change.
// Pushes are batched, retried, and never block the UI.
//
// Deliberate differences from the web, all about ordering:
//   - local changes made while the sign-in pull is out wait for it, so they can't overwrite a
//     newer account row before the merge sees it;
//   - one request at a time, so an older push can't land after a newer one;
//   - "Start over" during the pull skips the merge (the old rows would come back), and the clear
//     is retried like a push and always runs before the next push.
//
// Puzzles sync on their own, in PuzzleSync, so nothing wrong there ever holds up the lines.
import Foundation

// The engine is plain Foundation, so apps/ios/Package.swift unit-tests it on Linux. The network
// monitor (Apple's Network) and the Supabase transport build only in the app.
#if canImport(Network)
    import Network
#endif
#if canImport(Supabase)
    import Supabase
#endif

// The account's learner row as stored: raw JSON, cleaned by ProgressRules.fromRows.
struct RemoteProgress: Sendable {
    var rows: [LineRow]
    var lastOpened: JSONValue?
    var repertoire: JSONValue?
    var chesscom: JSONValue? = nil
}

// What one push sends: line rows, and the learner row when it changed.
struct LearnerRow: Equatable, Sendable {
    var lastOpened: LastOpened?
    var repertoire: [String: RepertoireMark]
    var chesscom: ChessComLink? = nil
}

// The network side, a protocol so the tests replace it (they never touch the network).
protocol SyncTransport: Sendable {
    func pull(user: UUID) async throws -> RemoteProgress
    func push(user: UUID, rows: [LineRow], learner: LearnerRow?, at: String) async throws
    func clear(user: UUID) async throws
}

@MainActor final class ProgressSync {
    nonisolated static let pushDelay: Duration = .milliseconds(800)
    nonisolated static let retryDelay: Duration = .seconds(10)

    private let store: ProgressStore
    private let transport: SyncTransport
    private let puzzles: PuzzleSync?
    private let pushDelay: Duration
    private let retryDelay: Duration

    private(set) var user: UUID?
    // True once this user's sign-in pull has merged; pushes wait for it.
    private var merged = false
    private var pullFailed = false
    private var pendingKeys = Set<String>()
    private var pendingLearner = false
    // "Start over" asked to delete the account's rows. It runs before any push, and waits for
    // the sign-in pull so the old rows aren't merged back.
    private var pendingClear = false
    // One request at a time, so an older push (or the clear) can't land after a newer one.
    private var inFlight = false
    private var timer: Task<Void, Never>?
    private var pullTask: Task<Void, Never>?
    private var connected = false

    init(
        store: ProgressStore, transport: SyncTransport, puzzles: PuzzleTransport? = nil,
        pushDelay: Duration = ProgressSync.pushDelay, retryDelay: Duration = ProgressSync.retryDelay
    ) {
        self.store = store
        self.transport = transport
        self.puzzles = puzzles.map {
            PuzzleSync(
                store: store, transport: $0, pushDelay: pushDelay, retryDelay: retryDelay)
        }
        self.pushDelay = pushDelay
        self.retryDelay = retryDelay
    }

    // Hooks into the store. Idempotent.
    func connect() {
        guard !connected else { return }
        connected = true
        store.onLocalChange = { [weak self] keys, learner in self?.queuePush(keys, learner) }
        store.onPuzzleChange = { [weak self] ids in self?.puzzles?.changed(ids) }
        store.onReset = { [weak self] in self?.clearRemote() }
    }

    // MARK: - Account changes

    func userChanged(_ id: UUID?) {
        guard id != user else { return }
        user = id
        puzzles?.userChanged(id)
        merged = false
        pullFailed = false
        pendingKeys.removeAll()
        pendingLearner = false
        pendingClear = false
        timer?.cancel()
        timer = nil
        pullTask?.cancel()
        pullTask = nil
        // A request still in flight for the previous user finishes on its own; `inFlight` holds
        // this user's work back until it has.
        if let id { pull(id) }
    }

    // The network came back: retry whatever was waiting on it.
    func networkReturned() {
        guard let user else { return }
        puzzles?.networkReturned()
        if pullFailed {
            pull(user)
        } else {
            schedule(.zero)
        }
    }

    // MARK: - Pull and merge

    private func pull(_ id: UUID) {
        pullFailed = false
        pullTask?.cancel()
        pullTask = Task { [weak self, transport] in
            let result: RemoteProgress?
            do {
                result = try await transport.pull(user: id)
            } catch {
                result = nil
            }
            guard let self, !Task.isCancelled, self.user == id else { return }
            if let result {
                self.applyPull(result)
            } else {
                // Offline or a server hiccup: try again later (or as soon as the network returns).
                self.pullFailed = true
                try? await Task.sleep(for: self.retryDelay)
                guard !Task.isCancelled, self.user == id, self.pullFailed else { return }
                self.pull(id)
            }
        }
    }

    private func applyPull(_ result: RemoteProgress) {
        merged = true
        // Started over while the pull was out: the account is about to be cleared, so don't merge
        // its old rows back. The clear runs first, then any change made since.
        if pendingClear {
            schedule(.zero)
            return
        }
        let remote = ProgressRules.fromRows(
            result.rows, rawLastOpened: result.lastOpened, rawRepertoire: result.repertoire,
            rawChessCom: result.chesscom)
        let next = ProgressRules.merge(local: store.state, remote: remote)
        store.replace(next)
        // Push everything the account doesn't have yet (or has older).
        for (key, p) in next.lines where p != remote.lines[key] { pendingKeys.insert(key) }
        let noMarks: [String: RepertoireMark] = [:]
        if (next.lastOpened != nil && next.lastOpened?.at != remote.lastOpened?.at)
            || (next.repertoire ?? noMarks) != (remote.repertoire ?? noMarks)
            || next.chesscom != remote.chesscom
        {
            pendingLearner = true
        }
        schedule(.zero)
    }

    // MARK: - Push

    // Called by ProgressStore after every local write.
    private func queuePush(_ keys: [String], _ learnerChanged: Bool) {
        guard user != nil else { return }
        pendingKeys.formUnion(keys)
        if learnerChanged { pendingLearner = true }
        schedule(pushDelay)
    }

    private var hasWork: Bool { pendingClear || !pendingKeys.isEmpty || pendingLearner }

    private func schedule(_ delay: Duration) {
        guard user != nil, merged, hasWork else { return }
        timer?.cancel()
        timer = Task { [weak self] in
            if delay > .zero {
                try? await Task.sleep(for: delay)
            }
            guard let self, !Task.isCancelled else { return }
            self.timer = nil
            self.pump()
        }
    }

    // Starts the next request: the clear first, then a push of everything pending. While one is
    // in flight, new work only waits in the pending set; finishing reschedules it at once.
    private func pump() {
        guard let id = user, merged, !inFlight, hasWork else { return }
        inFlight = true
        if pendingClear {
            Task { [weak self, transport] in
                let ok = (try? await transport.clear(user: id)) != nil
                self?.finished(id, ok: ok) { if ok { $0.pendingClear = false } }
            }
            return
        }

        let state = store.state
        let keys = pendingKeys.sorted()
        let learnerToo = pendingLearner
        pendingKeys.removeAll()
        pendingLearner = false
        let rows = keys.compactMap { k in state.lines[k].map { ProgressRules.toRow(k, $0) } }
        let learner =
            learnerToo
            ? LearnerRow(
                lastOpened: state.lastOpened, repertoire: state.repertoire ?? [:],
                chesscom: state.chesscom) : nil
        if rows.isEmpty && learner == nil {
            inFlight = false
            return
        }
        Task { [weak self, transport] in
            let ok =
                (try? await transport.push(
                    user: id, rows: rows, learner: learner, at: ISODate.string(Date()))) != nil
            self?.finished(id, ok: ok) { sync in
                // Offline or a server hiccup: put it all back for the retry, unless the learner
                // started over meanwhile (the clear dropped it on purpose).
                guard !ok, !sync.pendingClear else { return }
                sync.pendingKeys.formUnion(keys)
                if learnerToo { sync.pendingLearner = true }
            }
        }
    }

    // A request ended. `update` runs only if the same user is still signed in.
    private func finished(_ id: UUID, ok: Bool, _ update: (ProgressSync) -> Void) {
        inFlight = false
        guard user == id else {
            // Signed out or switched account meanwhile: start the new account's work, if any.
            schedule(.zero)
            return
        }
        update(self)
        schedule(ok ? .zero : retryDelay)
    }

    // MARK: - Start over

    // "Start over": delete the account's progress too, so the next sign-in doesn't bring it back.
    // Retried like a push until it succeeds; pushes wait for it.
    private func clearRemote() {
        guard user != nil else { return }
        puzzles?.clear()
        pendingKeys.removeAll()
        pendingLearner = false
        pendingClear = true
        schedule(.zero)
    }

    #if canImport(Network)
        // MARK: - Network

        private var monitor: NWPathMonitor?

        // Retries as soon as the phone is back online (the web's "online" event).
        func startNetworkMonitor() {
            guard monitor == nil else { return }
            let monitor = NWPathMonitor()
            self.monitor = monitor
            let last = LastPath()
            monitor.pathUpdateHandler = { [weak self] path in
                let online = path.status == .satisfied
                let wasOnline = last.online
                last.online = online
                guard online, !wasOnline else { return }
                Task { @MainActor in self?.networkReturned() }
            }
            monitor.start(queue: DispatchQueue(label: "chesshouse.sync.network"))
        }
    #endif
}

#if canImport(Network)

    // The previous path status. Only touched on the monitor's own serial queue.
    private final class LastPath: @unchecked Sendable {
        var online = true
    }
#endif

// MARK: - Supabase rows

// The rows the transport sends and reads, kept outside it so the tests can encode them.
enum SyncRows {
    struct LearnerSelect: Decodable {
        let last_opened: JSONValue?
        let repertoire: JSONValue?
        let chesscom: JSONValue?
    }

    struct LineUpsert: Encodable {
        let row: LineRow
        let user_id: String
        let updated_at: String

        enum CodingKeys: String, CodingKey {
            case user_id, line_key, learned_at, card, last_drill, trouble, updated_at
        }
        // Every key on every row, null when empty: PostgREST bulk upserts need the same columns.
        func encode(to encoder: Encoder) throws {
            var c = encoder.container(keyedBy: CodingKeys.self)
            try c.encode(user_id, forKey: .user_id)
            try c.encode(row.line_key, forKey: .line_key)
            try c.encode(row.learned_at, forKey: .learned_at)
            try c.encode(row.card, forKey: .card)
            try c.encode(row.last_drill, forKey: .last_drill)
            try c.encode(row.trouble, forKey: .trouble)
            try c.encode(updated_at, forKey: .updated_at)
        }
    }

    struct PuzzleUpsert: Encodable {
        let row: PuzzleRow
        let user_id: String
        let updated_at: String

        enum CodingKeys: String, CodingKey { case user_id, updated_at }
        func encode(to encoder: Encoder) throws {
            try row.encode(to: encoder)
            var c = encoder.container(keyedBy: CodingKeys.self)
            try c.encode(user_id, forKey: .user_id)
            try c.encode(updated_at, forKey: .updated_at)
        }
    }

    struct LearnerUpsert: Encodable {
        let user_id: String
        let last_opened: LastOpened?
        let repertoire: [String: RepertoireMark]
        var chesscom: ChessComLink? = nil
        let updated_at: String

        enum CodingKeys: String, CodingKey {
            case user_id, last_opened, repertoire, chesscom, updated_at
        }
        func encode(to encoder: Encoder) throws {
            var c = encoder.container(keyedBy: CodingKeys.self)
            try c.encode(user_id, forKey: .user_id)
            try c.encode(last_opened, forKey: .last_opened)
            try c.encode(repertoire, forKey: .repertoire)
            // No key without a link, so neither the insert nor the update writes null (the
            // server's trigger also never lets null replace a link), as on the web.
            try c.encodeIfPresent(chesscom, forKey: .chesscom)
            try c.encode(updated_at, forKey: .updated_at)
        }
    }
}

// MARK: - Supabase transport

#if canImport(Supabase)

    // The same tables, columns and conflict targets as progress-sync.ts and supabase/migrations.
    // RLS is own-rows-only, so every row carries the signed-in user's id.
    struct SupabaseSyncTransport: SyncTransport, PuzzleTransport {
        let client: SupabaseClient
        typealias LearnerSelect = SyncRows.LearnerSelect
        typealias LineUpsert = SyncRows.LineUpsert
        typealias LearnerUpsert = SyncRows.LearnerUpsert

        // Postgres prints uuids in lower case; match it.
        private func uid(_ user: UUID) -> String { user.uuidString.lowercased() }

        func pull(user: UUID) async throws -> RemoteProgress {
            async let lines: [LineRow] = client.from("line_progress")
                .select("line_key, learned_at, card, last_drill, trouble")
                .eq("user_id", value: uid(user))
                .execute().value
            async let learner: [LearnerSelect] = client.from("learner")
                .select("last_opened, repertoire, chesscom")
                .eq("user_id", value: uid(user))
                .limit(1)
                .execute().value
            let (rows, learnerRows) = try await (lines, learner)
            return RemoteProgress(
                rows: rows, lastOpened: learnerRows.first?.last_opened,
                repertoire: learnerRows.first?.repertoire, chesscom: learnerRows.first?.chesscom)
        }

        func push(user: UUID, rows: [LineRow], learner: LearnerRow?, at: String) async throws {
            let id = uid(user)
            try await withThrowingTaskGroup(of: Void.self) { group in
                if !rows.isEmpty {
                    let body = rows.map { LineUpsert(row: $0, user_id: id, updated_at: at) }
                    group.addTask {
                        try await client.from("line_progress")
                            .upsert(body, onConflict: "user_id,line_key", returning: .minimal)
                            .execute()
                    }
                }
                if let learner {
                    let body = LearnerUpsert(
                        user_id: id, last_opened: learner.lastOpened,
                        repertoire: learner.repertoire, chesscom: learner.chesscom,
                        updated_at: at)
                    group.addTask {
                        try await client.from("learner")
                            .upsert(body, onConflict: "user_id", returning: .minimal)
                            .execute()
                    }
                }
                try await group.waitForAll()
            }
        }

        func clear(user: UUID) async throws {
            try await client.from("line_progress").delete().eq("user_id", value: uid(user))
                .execute()
            try await client.from("learner").delete().eq("user_id", value: uid(user)).execute()
        }

        func pullPuzzles(user: UUID, after: String?, limit: Int) async throws -> [JSONValue] {
            var query = client.from("puzzle_progress")
                .select("puzzle_id, slug, solved, step, due, at")
                .eq("user_id", value: uid(user))
            if let after { query = query.gt("puzzle_id", value: after) }
            return try await query.order("puzzle_id").limit(limit).execute().value
        }

        func pushPuzzles(user: UUID, rows: [PuzzleRow], at: String) async throws {
            let id = uid(user)
            let body = rows.map { SyncRows.PuzzleUpsert(row: $0, user_id: id, updated_at: at) }
            try await client.from("puzzle_progress")
                .upsert(body, onConflict: "user_id,puzzle_id", returning: .minimal)
                .execute()
        }

        func clearPuzzles(user: UUID) async throws {
            try await client.from("puzzle_progress").delete().eq("user_id", value: uid(user))
                .execute()
        }
    }
#endif
