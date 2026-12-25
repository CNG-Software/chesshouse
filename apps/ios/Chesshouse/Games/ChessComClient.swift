// The only code in the app that calls Chess.com (the web's twin is apps/web/lib/chesscom.ts). It
// reads a learner's own public games through the Published-Data API: no keys, no sign-in.
//
// Chess.com's rules for the API shape this file:
// - Requests are strictly serial (parallel ones can get 429s), across every caller.
// - A User-Agent names the app and, when one is configured, a contact address, so Chess.com can
//   reach us before blocking.
// - Refreshes stay cheap: a finished month is read once and never fetched again, and an
//   unfinished one (the current month) is revalidated with its ETag (a 304 reuses it).
//
// loadAllGames reads the player's WHOLE history: the archive list (always fetched), then every
// month newest to oldest, one request at a time, in the background, reporting progress after each
// month. Cancelling the task stops it before the next request; what it read stays cached, so the
// next run resumes there.
//
// The cache (Caches/chesscom/<player>/, one file per month) holds each month's standard games as
// records: the moves as SAN (for the game viewer and the analysis), never a raw PGN. A month is
// `final` once it is finished (finalAfterDays into the next one) and was read whole. Another
// player's folder is dropped when a player loads, and so is the v1.03 single-file cache. Nothing
// here is learner state; the system may clear it and we just read again.
// The feature is off unless GamesConfig.enabled (docs/decisions/infra-tooling.md).
import Foundation

enum ChessComError: Error, Equatable, LocalizedError {
    case notFound  // no such player
    case offline
    case busy  // 429: too many requests
    case failed  // anything else
    case unreadable  // the archive list came back empty or missing most months we know

    // The web's wording (lib/chesscom.ts).
    var errorDescription: String? {
        switch self {
        case .notFound: "Chess.com has no player with that username."
        case .offline: "You're offline. Connect to the internet and try again."
        case .busy: "Chess.com is busy. Try again in a minute."
        case .failed: "Couldn't reach Chess.com. Try again later."
        case .unreadable: "Couldn't read your games from Chess.com. Try again later."
        }
    }
}

// How a game ended, from the losing (or drawing) side's Chess.com result code.
enum GameEnd: String, Codable, Sendable {
    case checkmate, resignation, time, abandonment, agreement, repetition, stalemate
    case insufficient  // insufficient material (also time out against it)
    case fiftyMove = "fifty-moves"
    case other

    init(code: String) {
        switch code {
        case "checkmated": self = .checkmate
        case "resigned": self = .resignation
        case "timeout": self = .time
        case "abandoned": self = .abandonment
        case "agreed": self = .agreement
        case "repetition": self = .repetition
        case "stalemate": self = .stalemate
        case "insufficient", "timevsinsufficient": self = .insufficient
        case "50move": self = .fiftyMove
        default: self = .other
        }
    }
}

// Chess.com's time classes; anything else (or none) is "other".
enum TimeClass: String, Codable, Sendable {
    case bullet, blitz, rapid, daily, other
}

struct GamePlayer: Codable, Equatable, Sendable {
    let name: String
    let rating: Int?
}

// One finished standard game, from the learner's side (the web's GameRecord).
struct GameRecord: Codable, Equatable, Sendable, Identifiable {
    let id: String  // the game's URL, which is also its id
    let url: String
    let endTime: String  // ISO-8601, as ISODate writes it
    let color: Side  // the learner's colour
    let result: GameResult
    let how: GameEnd
    let me: GamePlayer
    let opponent: GamePlayer
    let timeClass: TimeClass
    let sans: [String]  // every move, movetext(pgn)

    // The analysis's input (Games/GameInsights.swift).
    var input: GameInput {
        GameInput(id: id, endTime: endTime, color: color, result: result, sans: sans)
    }
}

enum ChessComClient {
    static let base = "https://api.chess.com/pub/player"
    // How many of the newest games "What to work on" analyses (the web's RECENT_GAMES).
    static let recentGames = 100
    // A record keeps at most this many plies (the web's MAX_PLIES), so a freak game can't bloat
    // the cache.
    static let maxPlies = 1000
    // A month counts as finished this many days into the next one: the API can lag 12-24 hours.
    static let finalAfterDays = 2

    // A run's progress, after the archive list and after each month it fetched (the web's
    // LoadProgress).
    struct LoadProgress: Sendable {
        // Every game known so far (this run's months and the cache's), newest first.
        let games: [GameRecord]
        let oldest: String?  // the oldest month among them, "YYYY-MM"; nil while there are none
        // How many of the newest games this run has confirmed (fetched, or a finished cached
        // month): once it reaches recentGames, or `done`, the newest recentGames are final.
        let checked: Int
        let done: Bool  // every month has been read
    }

    // Whether a player exists.
    static func checkUser(_ username: String) async throws -> Bool {
        guard let name = normalized(username) else { return false }
        do {
            _ = try await get("\(base)/\(name)", etag: nil)
            return true
        } catch ChessComError.notFound {
            return false
        }
    }

    // The player's whole history of standard games (rules "chess", no variants), newest first.
    // A finished month already in the cache isn't fetched again. `onProgress` hears after the
    // archive list and after each fetched month. Cancelling the calling task stops the run before
    // the next request (CancellationError); a month Chess.com no longer has is skipped; any other
    // error ends the run and is thrown (the games so far already went to onProgress).
    static func loadAllGames(
        username: String, onProgress: @escaping @Sendable (LoadProgress) async -> Void
    ) async throws -> [GameRecord] {
        guard let name = normalized(username) else { throw ChessComError.notFound }
        var months = await store.months(name)
        try Task.checkCancellation()
        guard let list = try await get("\(base)/\(name)/games/archives", etag: nil).body,
            let decoded = try? JSONDecoder().decode(Archives.self, from: list)
        else { throw ChessComError.failed }
        let archives = decoded.archives.filter { $0.hasPrefix(base) && monthOf($0) != nil }

        // An empty list while the cache has months, or one missing most of the months we know,
        // is a glitch, not a deleted history: keep the cache (and what's shown) and say so.
        let listed = Set(archives)
        let known = months.filter { !$0.value.games.isEmpty }.keys
        let unlisted = known.filter { !listed.contains($0) }.count
        if !months.isEmpty && (archives.isEmpty || (known.count >= 4 && unlisted * 2 > known.count))
        {
            throw ChessComError.unreadable
        }

        // What the run knows: the cache, limited to the months Chess.com still lists.
        for url in months.keys where !listed.contains(url) { months[url] = nil }
        await store.keep(name, only: listed)
        var checked = 0
        func report(_ done: Bool) async {
            let games = newestFirst(months.values.flatMap(\.games))
            let oldest = months.filter { !$0.value.games.isEmpty }.keys.compactMap(monthOf).min()
            await onProgress(
                LoadProgress(games: games, oldest: oldest, checked: checked, done: done))
        }
        await report(false)

        // The list runs oldest first: read the newest months first, one request at a time.
        for url in archives.reversed() {
            try Task.checkCancellation()  // the screen went away: stop asking
            let kept = months[url]
            if let kept, kept.final {
                checked += kept.games.count
                continue
            }
            let month: Month
            do {
                month = try await fetchMonth(url, player: name, cached: kept)
            } catch ChessComError.notFound {
                continue  // a month gone from Chess.com
            }
            // A run cancelled while the month was on its way neither keeps nor reports it.
            try Task.checkCancellation()
            months[url] = month
            await store.put(name, url: url, month)
            checked += month.games.count
            await report(false)
        }
        try Task.checkCancellation()
        await report(true)
        return newestFirst(months.values.flatMap(\.games))
    }

    // Every cached game of this player, newest first (empty when there are none), for an instant
    // first paint. Reads the month files once per launch, off the main thread.
    static func cachedGames(username: String) async -> [GameRecord] {
        guard let name = normalized(username) else { return [] }
        return newestFirst(await store.months(name).values.flatMap(\.games))
    }

    // One cached game of this player, by id (the game viewer, when the list isn't loaded).
    static func findGame(username: String, id: String) async -> GameRecord? {
        guard let name = normalized(username) else { return nil }
        for m in await store.months(name).values {
            if let g = m.games.first(where: { $0.id == id }) { return g }
        }
        return nil
    }

    static func newestFirst(_ games: [GameRecord]) -> [GameRecord] {
        games.sorted { $0.endTime > $1.endTime }
    }

    // "YYYY-MM" from an archive URL (…/games/YYYY/MM), or nil.
    static func monthOf(_ url: String) -> String? {
        let parts = url.split(separator: "/")
        guard parts.count >= 2, let y = parts.dropLast().last, let m = parts.last,
            y.count == 4, m.count == 2, Int(y) != nil, Int(m) != nil
        else { return nil }
        return "\(y)-\(m)"
    }

    // MARK: - Months

    // A month from the API: every standard game of the player's, newest first. With `cached`
    // (an unfinished month read before), If-None-Match makes an unchanged month a 304.
    private static func fetchMonth(_ url: String, player: String, cached: Month?)
        async throws -> Month
    {
        let res = try await get(url, etag: cached?.etag)
        guard let body = res.body else {
            // 304: unchanged since we read it (it may have become final meanwhile).
            if let cached {
                return Month(final: isFinal(url), etag: res.etag, games: cached.games)
            }
            throw ChessComError.failed
        }
        guard let month = try? JSONDecoder().decode(MonthBody.self, from: body) else {
            throw ChessComError.failed
        }
        let games = (month.games ?? []).compactMap { record($0, player: player) }
        return Month(final: isFinal(url), etag: res.etag, games: newestFirst(games))
    }

    // An archive URL ends in /YYYY/MM. It is final once the next month is finalAfterDays old.
    static func isFinal(_ url: String, now: Date = Date()) -> Bool {
        let parts = url.split(separator: "/")
        guard parts.count >= 2, let y = Int(parts[parts.count - 2]), let m = Int(parts.last!)
        else { return false }
        var utc = Calendar(identifier: .gregorian)
        utc.timeZone = TimeZone(identifier: "UTC")!
        guard
            let next = utc.date(
                from: DateComponents(year: m == 12 ? y + 1 : y, month: m == 12 ? 1 : m + 1, day: 1))
        else { return false }
        return now >= next.addingTimeInterval(TimeInterval(finalAfterDays * 86_400))
    }

    // One archive game as a record from the learner's side; nil for variants, a game the
    // player wasn't in, or one missing a field.
    static func record(_ g: MonthBody.Game, player: String) -> GameRecord? {
        guard g.rules == "chess", let url = g.url, let pgn = g.pgn, let end = g.end_time,
            let white = g.white, let black = g.black
        else { return nil }
        let me = player.lowercased()
        let (color, mine, theirs): (Side, MonthBody.Player, MonthBody.Player)
        if white.username?.lowercased() == me {
            (color, mine, theirs) = (.white, white, black)
        } else if black.username?.lowercased() == me {
            (color, mine, theirs) = (.black, black, white)
        } else {
            return nil
        }
        guard let code = mine.result else { return nil }
        let result = GameInsights.resultOf(code)
        // The side that lost (or either side, in a draw) says how it ended.
        let how = GameEnd(code: (result == .win ? theirs.result : code) ?? "")
        return GameRecord(
            id: url, url: url, endTime: ISODate.string(Date(timeIntervalSince1970: end)),
            color: color, result: result, how: how,
            me: GamePlayer(name: nonEmpty(mine.username) ?? player, rating: mine.rating),
            opponent: GamePlayer(
                name: nonEmpty(theirs.username) ?? "Opponent", rating: theirs.rating),
            timeClass: g.time_class.flatMap(TimeClass.init(rawValue:)) ?? .other,
            sans: Array(GameInsights.movetext(pgn).prefix(maxPlies)))
    }

    private static func nonEmpty(_ s: String?) -> String? {
        guard let s, !s.isEmpty else { return nil }
        return s
    }

    // MARK: - HTTP

    // One GET through the serial queue, retried once after a second when the network or the
    // server (5xx) lets it down, like the web. The body is nil on a 304.
    private static func get(_ url: String, etag: String?) async throws -> (
        body: Data?, etag: String?
    ) {
        guard let u = URL(string: url) else { throw ChessComError.failed }
        var request = URLRequest(url: u, cachePolicy: .reloadIgnoringLocalCacheData)
        request.setValue(userAgent, forHTTPHeaderField: "User-Agent")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        if let etag { request.setValue(etag, forHTTPHeaderField: "If-None-Match") }
        let sent = request
        for attempt in 0..<2 {
            let retry = attempt == 0
            let (status, data, tag): (Int, Data, String?)
            do {
                (status, data, tag) = try await serial.run {
                    let (data, response) = try await session.data(for: sent)
                    let http = response as? HTTPURLResponse
                    return (
                        http?.statusCode ?? 0, data, http?.value(forHTTPHeaderField: "ETag")
                    )
                }
            } catch let e as URLError {
                if e.code == .cancelled { throw CancellationError() }
                if offlineCodes.contains(e.code) { throw ChessComError.offline }
                if retry {
                    try await Task.sleep(for: .seconds(1))
                    continue
                }
                throw ChessComError.failed
            }
            switch status {
            case 200..<300: return (data, tag)
            case 304: return (nil, tag ?? etag)
            case 404, 410: throw ChessComError.notFound
            case 429: throw ChessComError.busy
            case 500..<600 where retry:
                try await Task.sleep(for: .seconds(1))
            default: throw ChessComError.failed
            }
        }
        throw ChessComError.failed
    }

    private static let offlineCodes: Set<URLError.Code> = [
        .notConnectedToInternet, .networkConnectionLost, .dataNotAllowed,
        .internationalRoamingOff, .cannotFindHost, .dnsLookupFailed,
    ]

    // Our own ETag handling, so no URLCache: a second cache would answer 304s for us.
    private static let session: URLSession = {
        let c = URLSessionConfiguration.ephemeral
        c.urlCache = nil
        c.requestCachePolicy = .reloadIgnoringLocalCacheData
        c.timeoutIntervalForRequest = 20
        c.waitsForConnectivity = false
        return URLSession(configuration: c)
    }()

    // "Chesshouse/1.04 (contact: …)": the app's version, and the contact only when one is
    // configured.
    static var userAgent: String {
        let version =
            Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String
            ?? "1"
        let contact = GamesConfig.contact.map { " (contact: \($0))" } ?? ""
        return "Chesshouse/\(version)\(contact)"
    }

    // Chess.com usernames are letters, digits, "_" and "-"; the API wants them lowercase.
    static func normalized(_ username: String) -> String? {
        let name = username.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        let allowed = CharacterSet(charactersIn: "abcdefghijklmnopqrstuvwxyz0123456789_-")
        guard (1...50).contains(name.count),
            name.unicodeScalars.allSatisfy({ allowed.contains($0) })
        else { return nil }
        return name
    }

    private static let serial = SerialQueue()

    // MARK: - JSON

    private struct Archives: Decodable { let archives: [String] }

    // Read defensively, like the web: a game missing a field is skipped, not the month.
    struct MonthBody: Decodable {
        let games: [Game]?
        struct Game: Decodable {
            let url: String?
            let pgn: String?
            let rules: String?
            let time_class: String?
            let end_time: Double?
            let white: Player?
            let black: Player?
        }
        struct Player: Decodable {
            let username: String?
            let rating: Int?
            let result: String?
        }
    }

    // MARK: - Cache

    // One month's games. `final`: the month is finished and was read whole, so it is never
    // fetched again; otherwise it is only there for the first paint and is revalidated.
    struct Month: Codable, Sendable {
        let final: Bool
        let etag: String?
        let games: [GameRecord]
    }

    fileprivate static let store = MonthStore()
}

// The month files, one folder per player, read once per launch and kept in memory: loadAllGames
// adds to it, and the viewer finds a game without reading the disk again.
private actor MonthStore {
    private struct Stored: Codable {
        static let version = 1
        var version = Stored.version
        let url: String
        let month: ChessComClient.Month
    }

    private var player: String?
    private var memory: [String: ChessComClient.Month] = [:]  // by archive URL

    private static var root: URL? {
        FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first?
            .appendingPathComponent("chesscom", isDirectory: true)
    }

    // This player's months, by archive URL. Loading another player drops the previous one's
    // folder (one linked account at a time) and the v1.03 single-file caches.
    func months(_ name: String) -> [String: ChessComClient.Month] {
        if player == name { return memory }
        player = name
        memory = [:]
        let fm = FileManager.default
        guard let root = Self.root else { return memory }
        let caches = root.deletingLastPathComponent()
        for file in (try? fm.contentsOfDirectory(atPath: caches.path)) ?? []
        where file.hasPrefix("chesscom-") && file.hasSuffix(".json") {
            try? fm.removeItem(at: caches.appendingPathComponent(file))
        }
        for other in (try? fm.contentsOfDirectory(atPath: root.path)) ?? [] where other != name {
            try? fm.removeItem(at: root.appendingPathComponent(other))
        }
        let dir = root.appendingPathComponent(name, isDirectory: true)
        let decoder = JSONDecoder()
        for file in (try? fm.contentsOfDirectory(atPath: dir.path)) ?? []
        where file.hasSuffix(".json") {
            // Validated on read: an old or unreadable file, or a game with no id, is dropped.
            let url = dir.appendingPathComponent(file)
            guard let data = try? Data(contentsOf: url),
                let stored = try? decoder.decode(Stored.self, from: data),
                stored.version == Stored.version,
                stored.month.games.allSatisfy({ !$0.id.isEmpty })
            else {
                try? fm.removeItem(at: url)
                continue
            }
            memory[stored.url] = stored.month
        }
        return memory
    }

    func put(_ name: String, url: String, _ month: ChessComClient.Month) {
        guard player == name, let root = Self.root, let key = ChessComClient.monthOf(url) else {
            return
        }
        memory[url] = month
        let dir = root.appendingPathComponent(name, isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        guard let data = try? JSONEncoder().encode(Stored(url: url, month: month)) else { return }
        try? data.write(to: dir.appendingPathComponent("\(key).json"), options: .atomic)
    }

    // Forgets the months Chess.com no longer lists.
    func keep(_ name: String, only listed: Set<String>) {
        guard player == name, let root = Self.root else { return }
        let dir = root.appendingPathComponent(name, isDirectory: true)
        for url in memory.keys where !listed.contains(url) {
            memory[url] = nil
            if let key = ChessComClient.monthOf(url) {
                try? FileManager.default.removeItem(at: dir.appendingPathComponent("\(key).json"))
            }
        }
    }
}

// Runs async operations one at a time, in the order they were asked for. An actor alone
// wouldn't do: it lets another call in while one awaits the network. Cancelling the caller
// reaches its operation: one that hasn't started never runs (CancellationError), and one in
// flight is cancelled (URLSession then throws).
private actor SerialQueue {
    private var tail: Task<Void, Never>?

    func run<T: Sendable>(_ op: @escaping @Sendable () async throws -> T) async throws -> T {
        let previous = tail
        let task = Task<T, Error> {
            await previous?.value
            try Task.checkCancellation()
            return try await op()
        }
        tail = Task { _ = try? await task.value }
        return try await withTaskCancellationHandler {
            try await task.value
        } onCancel: {
            task.cancel()
        }
    }
}
