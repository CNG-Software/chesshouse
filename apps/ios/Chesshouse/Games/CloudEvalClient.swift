// The only code in the app that calls Lichess (the web's twin is apps/web/lib/cloud-eval.ts): its
// cloud evaluations, positions Lichess has already analysed, for the game viewer's best moves and
// move verdicts. No engine runs anywhere.
//
// GET https://lichess.org/api/cloud-eval?fen=<fen>&multiPv=3 (no token):
//   200 {fen, knodes, depth, pvs: [{moves: "g1f3 d7d6 ...", cp} | {moves, mate}]}
//   404 when Lichess has no evaluation for the position: remembered for this launch.
//   429 when we ask too fast: every request pauses for a full minute.
// - One request in flight at a time, in the order asked (SerialLine below).
// - It keeps Lichess's lines raw (UCI with castling as king-takes-rook, "e1h1"), at most 3 lines
//   of 12 moves. The viewer turns them into standard UCI and SAN through GameReplay.line, which
//   knows the game's moves to the position, and drops a line that won't play.
// - Cache: in memory (the 600 most recently used positions), plus a small file in Caches
//   holding the 300 most recent, keyed by EPD (FEN fields 1-4, ReplayPly.epd). The system may
//   clear it; we just ask again. Failures (network, 5xx, nothing playable) are never cached.
// Nothing here is learner state.
import Foundation

// A Lichess evaluation as it came: lines best first, moves as Lichess writes them.
struct RawEval: Codable, Equatable, Sendable {
    struct Line: Codable, Equatable, Sendable {
        let moves: [String]
        var cp: Double? = nil
        var mate: Int? = nil
    }
    let depth: Int
    let lines: [Line]
}

enum CloudEvalAnswer: Equatable, Sendable {
    case found(RawEval)
    case missing  // Lichess has no evaluation of this position
    case paused  // a 429 pause is running (or the request was cancelled)
    case offline  // no connection; nothing remembered, so it's asked again later
    case failed  // an error or a request that took too long (15s); asked again later
}

actor CloudEvalClient {
    static let shared = CloudEvalClient()

    static let endpoint = "https://lichess.org/api/cloud-eval"
    static let keep = 300  // positions kept on disk, most recently used
    static let keepInMemory = 600
    static let pause: TimeInterval = 60
    static let maxLines = 3
    static let maxMoves = 12  // per line: the viewer shows a short line, not the whole search

    private var memory: [String: RawEval] = [:]
    private var recency: [String] = []  // epds, least recently used first
    private var missing: Set<String> = []  // 404s, this launch only
    private var pauseEnd: Date?
    private var restored = false
    private let line = SerialLine()

    // When the current 429 pause ends, or nil when not paused.
    var pausedUntil: Date? {
        guard let end = pauseEnd, end > Date() else { return nil }
        return end
    }

    // The cached answer for a position, without asking Lichess.
    func cached(_ epd: String) -> CloudEvalAnswer? {
        restore()
        if let hit = memory[epd] { return .found(hit) }
        return missing.contains(epd) ? .missing : nil
    }

    // The evaluation of the position `fen` (a full FEN, as chess.js writes it), keyed by `epd`.
    // Waits its turn behind any earlier request. Cancelling the calling task drops a request
    // that hasn't started; one already sent finishes and is cached (the caller ignores it).
    func evaluation(fen: String, epd: String) async -> CloudEvalAnswer {
        if let known = cached(epd) {
            if case .found = known { touch(epd) }
            return known
        }
        if pausedUntil != nil || Task.isCancelled { return .paused }
        return await line.run { await self.fetch(fen: fen, epd: epd) } ?? .paused
    }

    // MARK: - The request

    private func fetch(fen: String, epd: String) async -> CloudEvalAnswer {
        // Another request may have fetched this position, or a 429 come back, while it waited.
        if let known = cached(epd) { return known }
        if pausedUntil != nil { return .paused }
        var parts = URLComponents(string: Self.endpoint)
        parts?.queryItems = [
            URLQueryItem(name: "fen", value: fen), URLQueryItem(name: "multiPv", value: "3"),
        ]
        guard let url = parts?.url else { return .failed }
        var request = URLRequest(url: url)
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.setValue(Self.userAgent, forHTTPHeaderField: "User-Agent")
        let data: Data
        let status: Int
        do {
            let (body, response) = try await Self.session.data(for: request)
            data = body
            status = (response as? HTTPURLResponse)?.statusCode ?? 0
        } catch {
            let code = (error as? URLError)?.code
            if code == .cancelled { return .paused }
            return code.map(Self.offlineCodes.contains) == true ? .offline : .failed
        }
        switch status {
        case 200:
            // Only a 404 means "no evaluation"; a 200 with nothing usable is a failure.
            guard let eval = Self.read(data) else { return .failed }
            memory[epd] = eval
            touch(epd)
            save()
            return .found(eval)
        case 404:
            missing.insert(epd)
            return .missing
        case 429:
            pauseEnd = Date().addingTimeInterval(Self.pause)
            return .paused
        default:
            // A server error isn't remembered: the next step onto the position asks again.
            return .failed
        }
    }

    private static let offlineCodes: Set<URLError.Code> = [
        .notConnectedToInternet, .networkConnectionLost, .dataNotAllowed,
        .internationalRoamingOff, .cannotFindHost, .dnsLookupFailed,
    ]

    // Lichess's answer, at most 3 lines of 12 moves; nil when no line is usable.
    static func read(_ data: Data) -> RawEval? {
        struct Body: Decodable {
            let depth: Int?
            let pvs: [PV]?
        }
        struct PV: Decodable {
            let moves: String?
            let cp: Double?
            let mate: Int?
        }
        guard let body = try? JSONDecoder().decode(Body.self, from: data) else { return nil }
        let lines: [RawEval.Line] = (body.pvs ?? []).prefix(maxLines).compactMap { pv in
            let moves = (pv.moves ?? "").split(separator: " ").prefix(maxMoves).map(String.init)
            guard !moves.isEmpty else { return nil }
            if let cp = pv.cp { return RawEval.Line(moves: moves, cp: cp) }
            if let mate = pv.mate { return RawEval.Line(moves: moves, mate: mate) }
            return nil
        }
        return lines.isEmpty ? nil : RawEval(depth: body.depth ?? 0, lines: lines)
    }

    private static let session: URLSession = {
        let c = URLSessionConfiguration.ephemeral
        c.urlCache = nil
        c.timeoutIntervalForRequest = 15
        c.waitsForConnectivity = false
        return URLSession(configuration: c)
    }()

    // "Chesshouse/1.04": the app and its version, nothing about the learner.
    private static var userAgent: String {
        let version =
            Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String
            ?? "1"
        return "Chesshouse/\(version)"
    }

    // MARK: - Cache

    private struct Stored: Codable {
        static let version = 1
        var version = Stored.version
        var entries: [Entry]  // least recently used first
        struct Entry: Codable {
            let epd: String
            let eval: RawEval
        }
    }

    private static var fileURL: URL? {
        FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first?
            .appendingPathComponent("lichess-evals.json")
    }

    // Marks a found evaluation as just used; past keepInMemory the least recently used go.
    private func touch(_ epd: String) {
        if let i = recency.lastIndex(of: epd) { recency.remove(at: i) }
        recency.append(epd)
        while recency.count > Self.keepInMemory {
            memory[recency.removeFirst()] = nil
        }
    }

    // Loads the saved positions once. An old or unreadable file starts fresh.
    private func restore() {
        guard !restored else { return }
        restored = true
        guard let url = Self.fileURL, let data = try? Data(contentsOf: url),
            let stored = try? JSONDecoder().decode(Stored.self, from: data),
            stored.version == Stored.version
        else { return }
        for e in stored.entries where !e.epd.isEmpty && !e.eval.lines.isEmpty {
            memory[e.epd] = e.eval
            touch(e.epd)
        }
    }

    // Writes the `keep` most recently used positions.
    private func save() {
        guard let url = Self.fileURL else { return }
        let entries = recency.suffix(Self.keep).compactMap { epd in
            memory[epd].map { Stored.Entry(epd: epd, eval: $0) }
        }
        guard let data = try? JSONEncoder().encode(Stored(entries: entries)) else { return }
        try? data.write(to: url, options: .atomic)
    }
}

// Runs async operations one at a time, in the order they were asked for (an actor alone lets
// another call in while one awaits the network). A caller cancelled before its turn gets nil
// and its operation never runs; once running, the operation finishes (so its answer is cached)
// and the cancelled caller just ignores what comes back.
private actor SerialLine {
    private var tail: Task<Void, Never>?

    func run<T: Sendable>(_ op: @escaping @Sendable () async -> T) async -> T? {
        let previous = tail
        let dropped = CancelFlag()
        let task = Task<T?, Never> {
            await previous?.value
            if dropped.isSet { return nil }
            return await op()
        }
        tail = Task { _ = await task.value }
        return await withTaskCancellationHandler {
            await task.value
        } onCancel: {
            dropped.set()
        }
    }
}

// A thread-safe "the caller went away" mark (the cancellation handler runs on any thread).
private final class CancelFlag: @unchecked Sendable {
    private let lock = NSLock()
    private var value = false

    var isSet: Bool {
        lock.lock()
        defer { lock.unlock() }
        return value
    }

    func set() {
        lock.lock()
        value = true
        lock.unlock()
    }
}
