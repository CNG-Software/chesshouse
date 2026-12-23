// The only code in the app that calls Chess.com (the web's twin is apps/web/lib/chesscom.ts). It
// reads a learner's own public games through the Published-Data API: no keys, no sign-in.
//
// Chess.com's rules for the API shape this file:
// - Requests are strictly serial (parallel ones can get 429s), across every caller.
// - A User-Agent names the app and, when one is configured, a contact address, so Chess.com can
//   reach us before blocking.
// - Monthly archives are cached with their ETag, so a refresh sends If-None-Match and a 304
//   reuses the games already read. The cache holds only each month's ETag and the parsed games
//   (GameInput), never a raw PGN.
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

enum ChessComClient {
    static let base = "https://api.chess.com/pub/player"
    // About this many standard games are enough to see the patterns.
    static let defaultMax = 100
    // Our longest line is under 30 plies and the analysis never looks further, so a game keeps
    // only its opening (the web's KEEP_PLIES).
    static let keepPlies = 60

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
    static func loadGames(username: String, max: Int = defaultMax) async throws -> [GameInput] {
        guard let name = normalized(username) else { throw ChessComError.notFound }
        guard let list = try await get("\(base)/\(name)/games/archives", etag: nil).body,
            let decoded = try? JSONDecoder().decode(Archives.self, from: list)
        else { throw ChessComError.failed }
        let archives = decoded.archives.filter { $0.hasPrefix(base) }

        // A missing or unreadable cache file just means reading every month afresh.
        let cache = Cache.load(name)
        var used = Cache()
        var games: [GameInput] = []
        // The list runs oldest first; read the newest months first, one request at a time, and
        // stop as soon as there are enough games.
        for url in archives.reversed() {
            if games.count >= max { break }
            try Task.checkCancellation()  // the screen went away: stop asking
            do {
                let month = try await loadMonth(url, player: name, cached: cache.months[url])
                used.months[url] = month
                games += month.games
            } catch let e as ChessComError {
                // A missing month shouldn't sink the games already collected.
                if !games.isEmpty && e != .busy { break }
                throw e == .notFound ? ChessComError.failed : e
            }
        }
        // Keep only the months this read used, so the file can't grow forever.
        used.save(name)
        return Array(games.sorted { $0.endTime > $1.endTime }.prefix(max))
    }

    // MARK: - Months

    private static func loadMonth(_ url: String, player: String, cached: CachedMonth?)
        async throws -> CachedMonth
    {
        let res = try await get(url, etag: cached?.etag)
        guard let body = res.body else {
            if let cached { return cached }  // 304: unchanged since we read it
            throw ChessComError.failed
        }
        guard let month = try? JSONDecoder().decode(Month.self, from: body) else {
            throw ChessComError.failed
        }
        return CachedMonth(
            etag: res.etag, games: (month.games ?? []).compactMap { input($0, player: player) })
    }

    // One archive game as the analysis's input, from the learner's side; nil for variants or a
    // game the player wasn't in.
    static func input(_ g: Month.Game, player: String) -> GameInput? {
        guard g.rules == "chess", let url = g.url, let pgn = g.pgn, let end = g.end_time else {
            return nil
        }
        let me = player.lowercased()
        let side: (Side, Month.Player?) =
            g.white?.username?.lowercased() == me
            ? (.white, g.white)
            : g.black?.username?.lowercased() == me ? (.black, g.black) : (.white, nil)
        guard let code = side.1?.result else { return nil }
        return GameInput(
            id: url, endTime: ISODate.string(Date(timeIntervalSince1970: end)), color: side.0,
            result: GameInsights.resultOf(code),
            sans: Array(GameInsights.movetext(pgn).prefix(keepPlies)))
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
            let end_time: Double?
            let white: Player?
            let black: Player?
        }
        struct Player: Decodable {
            let username: String?
            let result: String?
        }
    }

    // MARK: - Cache

    struct CachedMonth: Codable {
        let etag: String?
        let games: [GameInput]
    }

    // One file per player in Caches (the system may clear it; then we just read again).
    private struct Cache: Codable {
        var months: [String: CachedMonth] = [:]

        static func url(_ player: String) -> URL? {
            FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first?
                .appendingPathComponent("chesscom-\(player).json")
        }

        static func load(_ player: String) -> Cache {
            guard let url = url(player), let data = try? Data(contentsOf: url),
                let cache = try? JSONDecoder().decode(Cache.self, from: data)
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
