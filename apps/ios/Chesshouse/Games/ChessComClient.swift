// The only code in the app that calls Chess.com (the web's twin is apps/web/lib/chesscom.ts). It
// reads a learner's own public games through the Published-Data API: no keys, no sign-in.
//
// Chess.com's rules for the API shape this file:
// - Requests are strictly serial (parallel ones can get 429s), across every caller.
// - A User-Agent names the app and, when one is configured, a contact address, so Chess.com can
//   reach us before blocking.
// - Refreshes stay cheap: a finished month is never fetched again while the cache holds what the
//   window needs from it, and the current month is revalidated with its ETag (a 304 reuses it).
//
// The cache (Caches, one file per player) keeps exactly the last loaded window: at most `max`
// game records, newest first, grouped by month with each month's ETag and whether all its games
// are kept. Records hold the moves as SAN (for the game viewer and the analysis), never a raw
// PGN. Nothing here is learner state; the system may clear it and we just read again.
// The feature is off unless GamesConfig.enabled (docs/decisions/infra-tooling.md).
import Foundation

enum ChessComError: Error, Equatable, LocalizedError {
    case notFound  // no such player
    case offline
    case busy  // 429: too many requests
    case failed  // anything else

    // The web's wording (lib/chesscom.ts).
    var errorDescription: String? {
        switch self {
        case .notFound: "Chess.com has no player with that username."
        case .offline: "You're offline. Connect to the internet and try again."
        case .busy: "Chess.com is busy. Try again in a minute."
        case .failed: "Couldn't reach Chess.com. Try again later."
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
    // About this many standard games are enough to see the patterns.
    static let defaultMax = 100
    // A record keeps at most this many plies (the web's MAX_PLIES), so a freak game can't bloat
    // the cache.
    static let maxPlies = 1000
    // A month counts as finished this many days into the next one: the API can lag 12-24 hours.
    static let finalAfterDays = 2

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

    // The player's newest standard games (rules "chess", no variants), newest first, at most
    // `max`.
    static func loadGames(username: String, max: Int = defaultMax) async throws -> [GameRecord] {
        guard let name = normalized(username) else { throw ChessComError.notFound }
        guard let list = try await get("\(base)/\(name)/games/archives", etag: nil).body,
            let decoded = try? JSONDecoder().decode(Archives.self, from: list)
        else { throw ChessComError.failed }
        let archives = decoded.archives.filter { $0.hasPrefix(base) }

        // A missing or unreadable cache file just means reading every month afresh.
        let cache = Cache.load(name)
        var used: [WindowMonth] = []
        var games: [GameRecord] = []
        // The list runs oldest first; read the newest months first, one request at a time, and
        // stop as soon as there are enough games.
        for url in archives.reversed() {
            let need = max - games.count
            if need <= 0 { break }
            try Task.checkCancellation()  // the screen went away: stop asking
            let cached = cache.months.first { $0.url == url }
            let month: WindowMonth
            if let cached, isFinal(url), cached.complete || cached.games.count >= need {
                // A finished month doesn't change, and the cache has the games the window needs.
                month = cached
            } else {
                do {
                    month = try await fetchMonth(
                        url, player: name, cached: cached?.complete == true ? cached : nil)
                } catch let e as ChessComError {
                    // A missing month shouldn't sink the games already collected.
                    if !games.isEmpty && e != .busy { break }
                    throw e == .notFound ? ChessComError.failed : e
                }
            }
            used.append(month)
            games += month.games
        }
        let window = Cache.window(used, max: max)
        window.save(name)
        return window.records
    }

    // The games from the last load, newest first, for painting before a refresh.
    static func cachedGames(username: String) -> [GameRecord] {
        guard let name = normalized(username) else { return [] }
        return Cache.load(name).records
    }

    // One game from the last load, by id (the game viewer).
    static func findGame(username: String, id: String) -> GameRecord? {
        cachedGames(username: username).first { $0.id == id }
    }

    // MARK: - Months

    // A month from the API: every standard game of the player's, newest first. With `cached`
    // (a complete month), If-None-Match makes an unchanged month a 304.
    private static func fetchMonth(_ url: String, player: String, cached: WindowMonth?)
        async throws -> WindowMonth
    {
        let res = try await get(url, etag: cached?.etag)
        guard let body = res.body else {
            if let cached { return cached }  // 304: unchanged since we read it
            throw ChessComError.failed
        }
        guard let month = try? JSONDecoder().decode(Month.self, from: body) else {
            throw ChessComError.failed
        }
        let games = (month.games ?? []).compactMap { record($0, player: player) }
            .sorted { $0.endTime > $1.endTime }
        return WindowMonth(url: url, etag: res.etag, complete: true, games: games)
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
    static func record(_ g: Month.Game, player: String) -> GameRecord? {
        guard g.rules == "chess", let url = g.url, let pgn = g.pgn, let end = g.end_time,
            let white = g.white, let black = g.black
        else { return nil }
        let me = player.lowercased()
        let (color, mine, theirs): (Side, Month.Player, Month.Player)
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

    // "Chesshouse/1.02 (contact: …)", the contact only when one is configured.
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
    struct Month: Decodable {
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

    // A month's part of the window: its games newest first, and whether they are all of them
    // (only then is its ETag kept and a 304 trusted).
    struct WindowMonth: Codable {
        let url: String
        let etag: String?
        let complete: Bool
        let games: [GameRecord]
    }

    private struct Cache: Codable {
        static let version = 3
        var version = Cache.version
        var months: [WindowMonth] = []  // newest first

        var records: [GameRecord] {
            months.flatMap(\.games).sorted { $0.endTime > $1.endTime }
        }

        // The months a load used, cut to the newest `max` games: the month that crosses the
        // limit keeps only its newest games and becomes incomplete.
        static func window(_ used: [WindowMonth], max: Int) -> Cache {
            var kept: [WindowMonth] = []
            var count = 0
            for m in used {
                let room = max - count
                if room <= 0 { break }
                if m.games.count <= room {
                    kept.append(m)
                } else {
                    kept.append(
                        WindowMonth(
                            url: m.url, etag: nil, complete: false,
                            games: Array(m.games.prefix(room))))
                }
                count += kept.last!.games.count
            }
            return Cache(months: kept)
        }

        static func url(_ player: String) -> URL? {
            FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first?
                .appendingPathComponent("chesscom-\(player).json")
        }

        // Validated on read: an old or unreadable file, or one with a game that has no id or
        // no moves list, counts as empty.
        static func load(_ player: String) -> Cache {
            guard let url = url(player), let data = try? Data(contentsOf: url),
                let cache = try? JSONDecoder().decode(Cache.self, from: data),
                cache.version == version,
                cache.months.allSatisfy({ m in m.games.allSatisfy { !$0.id.isEmpty } })
            else { return Cache() }
            return cache
        }

        func save(_ player: String) {
            guard let url = Self.url(player), let data = try? JSONEncoder().encode(self) else {
                return
            }
            try? data.write(to: url, options: .atomic)
        }
    }
}

// Runs async operations one at a time, in the order they were asked for. An actor alone
// wouldn't do: it lets another call in while one awaits the network.
private actor SerialQueue {
    private var tail: Task<Void, Never>?

    func run<T: Sendable>(_ op: @escaping @Sendable () async throws -> T) async throws -> T {
        let previous = tail
        let task = Task<T, Error> {
            await previous?.value
            return try await op()
        }
        tail = Task { _ = try? await task.value }
        return try await task.value
    }
}
