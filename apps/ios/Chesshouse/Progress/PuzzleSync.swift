// Account sync for puzzles (public.puzzle_progress), run by ProgressSync beside the lines' and
// apart from them: its own requests, queue and retries, so a table that isn't there yet, or any
// other trouble with puzzles, never holds up a line. PRIVATE to ProgressStore, like ProgressSync.
//
// One request at a time, in this order: delete ("Start over"), then read everything and merge it
// in, then push what the account lacks. A failure is retried after 10 seconds, then twice as long
// each time up to 5 minutes, or as soon as the network returns.
import Foundation

// The network side, a protocol so the tests replace it.
protocol PuzzleTransport: Sendable {
    // Up to `limit` rows ordered by puzzle_id, from the first one after `after` (nil: the start).
    // Raw JSON, cleaned by ProgressRules.fromPuzzleRows.
    func pullPuzzles(user: UUID, after: String?, limit: Int) async throws -> [JSONValue]
    func pushPuzzles(user: UUID, rows: [PuzzleRow], at: String) async throws
    func clearPuzzles(user: UUID) async throws
}

@MainActor final class PuzzleSync {
    nonisolated static let page = 1000  // Supabase returns at most this many rows a request
    nonisolated static let chunk = 500
    nonisolated static let longestRetry: Duration = .seconds(5 * 60)

    private let store: ProgressStore
    private let transport: PuzzleTransport
    private let pushDelay: Duration
    private let retryDelay: Duration
    private let longestRetry: Duration

    private var user: UUID?
    // This user's rows are merged in; pushes wait for it. False again after a failed push: by the
    // time it's retried, another device may have saved newer marks.
    private var merged = false
    private var pending = Set<String>()
    private var pendingClear = false
    private var inFlight = false
    // Failures since everything was last in step. A read that works between failing writes doesn't
    // reset it, or the two would alternate at the shortest wait for ever.
    private var failures = 0
    // The network returned while a request was out: if that one fails, try again at once.
    private var networkBack = false
    private var timer: Task<Void, Never>?

    init(
        store: ProgressStore, transport: PuzzleTransport, pushDelay: Duration, retryDelay: Duration,
        longestRetry: Duration = PuzzleSync.longestRetry
    ) {
        self.store = store
        self.transport = transport
        self.pushDelay = pushDelay
        self.retryDelay = retryDelay
        self.longestRetry = longestRetry
    }

    // MARK: - What asks for work

    func userChanged(_ id: UUID?) {
        user = id
        merged = false
        pending.removeAll()
        pendingClear = false
        failures = 0
        timer?.cancel()
        timer = nil
        schedule(.zero)
    }

    func networkReturned() {
        if inFlight { networkBack = true }
        schedule(.zero)
    }

    // After a local write. While requests are failing, the retry already waiting carries these
    // too; a new try doesn't rush it.
    func changed(_ ids: [String]) {
        guard user != nil else { return }
        pending.formUnion(ids)
        if failures == 0 { schedule(pushDelay) }
    }

    // "Start over": the account's rows go too. A pull still out is dropped when it lands.
    func clear() {
        guard user != nil else { return }
        pending.removeAll()
        pendingClear = true
        schedule(.zero)
    }

    // MARK: - One request at a time

    private var hasWork: Bool { pendingClear || !merged || !pending.isEmpty }

    // Work asked for while a request is out waits: finishing it schedules the next.
    private func schedule(_ delay: Duration) {
        guard user != nil, !inFlight, hasWork else { return }
        timer?.cancel()
        timer = Task { [weak self] in
            if delay > .zero { try? await Task.sleep(for: delay) }
            guard let self, !Task.isCancelled else { return }
            self.timer = nil
            self.start()
        }
    }

    private func start() {
        guard let id = user, !inFlight, hasWork else { return }
        inFlight = true
        Task { [weak self] in
            guard let self else { return }
            let ok: Bool
            if self.pendingClear {
                ok = await self.runClear(id)
            } else if !self.merged {
                ok = await self.runPull(id)
            } else {
                ok = await self.runPush(id)
            }
            self.inFlight = false
            let retryNow = self.networkBack
            self.networkBack = false
            guard self.user == id else {
                // Signed out or switched account meanwhile: start the new account's work, if any.
                self.schedule(.zero)
                return
            }
            if !ok {
                self.failures += 1
            } else if !self.hasWork {
                self.failures = 0
            }
            self.schedule(ok || retryNow ? .zero : self.retryAfter)
        }
    }

    // 10 s, 20 s, 40 s… up to 5 minutes.
    private var retryAfter: Duration {
        min(longestRetry, retryDelay * (1 << min(failures - 1, 16)))
    }

    private func runClear(_ id: UUID) async -> Bool {
        guard (try? await transport.clearPuzzles(user: id)) != nil else { return false }
        if user == id { pendingClear = false }
        return true
    }

    // Every row, page by page from the last id seen, so a row added meanwhile can't shift the
    // pages.
    private func runPull(_ id: UUID) async -> Bool {
        var rows: [JSONValue] = []
        while true {
            let after = rows.last?["puzzle_id"]?.string
            guard
                let page = try? await transport.pullPuzzles(
                    user: id, after: after, limit: Self.page)
            else { return false }
            guard user == id else { return false }
            rows += page
            // The id moves on every time, or a broken answer could be asked for again forever.
            guard page.count >= Self.page, let last = page.last?["puzzle_id"]?.string,
                last != after
            else { break }
        }
        // Started over while the pull was out: don't merge the old rows back. The delete runs
        // next, then a fresh pull.
        if pendingClear { return true }
        let remote = ProgressRules.fromPuzzleRows(rows)
        let next = ProgressRules.merge(local: store.state, remote: ProgressState(puzzles: remote))
        store.replace(next)
        // Push everything the account doesn't have yet (or has older). The comparison finds what
        // was already waiting, too.
        pending.removeAll()
        for (id, mark) in next.puzzles ?? [:] where mark != remote[id] { pending.insert(id) }
        merged = true
        return true
    }

    private func runPush(_ id: UUID) async -> Bool {
        let ids = pending.sorted().prefix(Self.chunk)
        pending.subtract(ids)  // a try made during the request queues again
        let marks = store.state.puzzles ?? [:]
        let rows = ids.compactMap { id in marks[id].map { ProgressRules.toPuzzleRow(id, $0) } }
        if rows.isEmpty { return true }
        if (try? await transport.pushPuzzles(user: id, rows: rows, at: ISODate.string(Date())))
            != nil
        {
            return true
        }
        // The next try reads the account again, which also finds these again. Not when the learner
        // switched account meanwhile: that account has its own state.
        if user == id { merged = false }
        return false
    }
}
