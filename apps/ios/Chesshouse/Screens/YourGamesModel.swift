// The state behind "Your games" (Screens/YourGamesView.swift), shared by that screen, the game
// viewer and the Progress tab's summary: the learner's whole Chess.com history, its analysis, the
// Lichess opening name of each game, and the list's page and filters (the web keeps those in the
// address; here they live as long as the app, so Back from a game lands where it left).
//
// Cached first: the cached games paint at once (no request), then the background load reads the
// months that are new or unfinished, newest first, one request at a time
// (ChessComClient.loadAllGames). The load runs while a Your games screen is showing (the list or
// a game from it) and stops shortly after the last one goes; the next visit resumes from the
// cache. "What to work on" analyses the newest 100 games, and their holes are added as trouble
// spots once per run, as soon as those 100 are final (ProgressStore.addGameHoles; `through`
// remembers the newest game already counted).
//
// Each game is named lazily (the deepest named catalog position in its first 36 plies,
// OpeningNames): the page on screen first, then the rest in the background, memoised by id.
import Observation
import SwiftUI

// The list's filters and page (the web's Query).
struct GamesQuery: Equatable {
    enum Result: String, CaseIterable, Identifiable {
        case all, wins, losses, draws, left
        var id: Self { self }
        var label: String {
            switch self {
            case .all: "All"
            case .wins: "Wins"
            case .losses: "Losses"
            case .draws: "Draws"
            case .left: "Left the line"
            }
        }
    }
    enum Colour: String, CaseIterable, Identifiable {
        case any, white, black
        var id: Self { self }
        var label: String {
            switch self {
            case .any: "Any"
            case .white: "White"
            case .black: "Black"
            }
        }
    }
    enum Time: String, CaseIterable, Identifiable {
        case any, bullet, blitz, rapid, daily
        var id: Self { self }
        var label: String {
            switch self {
            case .any: "Any"
            case .bullet: "Bullet"
            case .blitz: "Blitz"
            case .rapid: "Rapid"
            case .daily: "Daily"
            }
        }
    }

    var page = 1  // 1-based
    var result = Result.all
    var colour = Colour.any
    var time = Time.any
    var opening: String? = nil  // a Lichess family ("Sicilian Defense")
    var lesson: String? = nil  // one of our openings, by slug ("See these 4 games")
}

// The load, in one quiet status line (the web's Status).
enum GamesStatus: Equatable {
    case loading(games: Int, oldest: String?)
    case done(games: Int, marked: Marked)
    case error(message: String, games: Int, oldest: String?)
    case empty
}

// What adding the holes changed in Review: spots that are new, and spots already there that got
// another miss.
struct Marked: Equatable {
    var added = 0
    var again = 0
}

@MainActor @Observable final class YourGamesModel {
    static let shared = YourGamesModel()

    static let pageSize = 20
    // A game's name is the deepest named position in its first 36 plies (the web's NAME_PLIES).
    nonisolated static let namePlies = 36

    // Whose games these are (lowercased).
    private(set) var player: String?
    private(set) var records: [GameRecord] = []
    private(set) var summary: GameSummary?
    private(set) var status: GamesStatus = .loading(games: 0, oldest: nil)
    var query = GamesQuery()
    // Lichess names by game id; a game named without a match is in `nameless`.
    private(set) var names: [String: String] = [:]
    private var nameless: Set<String> = []

    private var verdicts: [String: GameVerdict] = [:]  // by id; a game is analysed once
    private var byId: [String: GameRecord] = [:]
    private var finished = false  // this launch has read the whole history of this player
    private var run = 0
    private var loadTask: Task<Void, Never>?
    private var nameTask: Task<Void, Never>?
    private var verdictTask: Task<Void, Never>?
    private var cacheTask: Task<Void, Never>?
    private var holesDone = false  // this run has added the holes
    private var marked = Marked()
    private var showing = 0  // Your games screens on screen
    private var waiters: [CheckedContinuation<Void, Never>] = []

    // Every line of every opening, in content order (ties break by it).
    let book = GameInsights.book(ContentStore.shared.openings)

    func summary(for username: String) -> GameSummary? {
        player == username.lowercased() ? summary : nil
    }

    func verdict(_ id: String) -> GameVerdict? { verdicts[id] }

    func record(_ id: String) -> GameRecord? { byId[id] }

    var loading: Bool {
        if case .loading = status { return loadTask != nil }
        return false
    }

    // MARK: - Loading

    // The cached games for `username`, analysed, with no request (the Progress tab, and the
    // first paint here). Reads the cache off the main thread.
    func showCached(_ username: String) {
        let name = username.lowercased()
        guard player != name else { return }
        reset()
        player = name
        let id = run
        cacheTask = Task {
            let cached = await ChessComClient.cachedGames(username: name)
            guard id == run, records.isEmpty, !cached.isEmpty else { return }
            show(cached)
            status = .loading(games: cached.count, oldest: Self.oldestMonth(cached))
        }
    }

    // A Your games screen appeared: paint the cache, and read the rest of the history unless
    // this launch already did.
    func appeared(_ username: String) {
        showing += 1
        showCached(username)
        if !finished && loadTask == nil { start(username) }
        nameMissing()
    }

    // One went away. The load stops once none is left (a second's grace covers the push from
    // the list to a game, which hides one screen just before showing the next).
    func disappeared() {
        showing = max(0, showing - 1)
        let id = run
        Task {
            try? await Task.sleep(for: .seconds(1))
            guard id == run, showing == 0 else { return }
            stop()
        }
    }

    // Refresh and pull to refresh: read again from the archive list. Returns once the newest
    // games are final (or the run ends), so the pull's spinner doesn't wait for the whole history.
    func refresh(_ username: String) async {
        showCached(username)
        start(username)
        await withCheckedContinuation { waiters.append($0) }
    }

    private func start(_ username: String) {
        loadTask?.cancel()
        run += 1
        let id = run
        holesDone = false
        marked = Marked()
        switch status {
        case .empty: status = .loading(games: 0, oldest: nil)
        case .loading(let games, let oldest), .error(_, let games, let oldest):
            status = .loading(games: games, oldest: oldest)
        case .done(let games, _):
            status = .loading(games: games, oldest: Self.oldestMonth(records))
        }
        loadTask = Task { await load(username, id) }
    }

    private func load(_ username: String, _ id: Int) async {
        defer {
            if id == run {
                loadTask = nil
                wake()
            }
        }
        let games: [GameRecord]
        do {
            games = try await ChessComClient.loadAllGames(username: username) { p in
                await self.progress(p, id, username)
            }
        } catch is CancellationError {
            return  // the screens went away: the next visit resumes from the cache
        } catch {
            guard id == run else { return }
            let message = (error as? ChessComError ?? .failed).errorDescription ?? ""
            if case .loading(let n, let oldest) = status {
                status = .error(message: message, games: n, oldest: oldest)
            } else {
                status = .error(message: message, games: records.count, oldest: nil)
            }
            Announce.say(message)
            return
        }
        guard id == run, !Task.isCancelled else { return }
        show(games)
        finished = true
        status = games.isEmpty ? .empty : .done(games: games.count, marked: marked)
        Announce.say(GamesWords.status(status) ?? "")
    }

    private func progress(_ p: ChessComClient.LoadProgress, _ id: Int, _ username: String) {
        guard id == run, !Task.isCancelled else { return }
        show(p.games)
        status = .loading(games: p.games.count, oldest: p.oldest)
        // The holes are added once per run, as soon as the newest games are final.
        if !holesDone && (p.checked >= ChessComClient.recentGames || p.done) {
            holesDone = true
            marked = addHoles(Array(p.games.prefix(ChessComClient.recentGames)), username)
            wake()
        }
    }

    private func wake() {
        let w = waiters
        waiters = []
        for c in w { c.resume() }
    }

    private func stop() {
        loadTask?.cancel()
        loadTask = nil
        verdictTask?.cancel()
        verdictTask = nil
        nameTask?.cancel()
        nameTask = nil
        run += 1
        wake()
    }

    private func show(_ games: [GameRecord]) {
        records = games
        byId = Dictionary(games.map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
        // A few new games (a month's worth) are analysed at once; a big cache in the background,
        // newest first, so the first paint isn't held up.
        let missing = games.filter { verdicts[$0.id] == nil }
        if missing.count <= Self.inlineVerdicts {
            for g in missing { verdicts[g.id] = GameInsights.verdict(g.input, book) }
        } else {
            analyseMissing()
        }
        updateSummary()
        nameMissing()
    }

    private static let inlineVerdicts = 60

    // "What to work on", once every one of the newest 100 games has its verdict.
    private func updateSummary() {
        let newest = records.prefix(ChessComClient.recentGames)
        let recent = newest.compactMap { verdicts[$0.id] }
        if recent.isEmpty {
            summary = nil
        } else if recent.count == newest.count {
            summary = GameInsights.summarise(recent, book)
        }
    }

    // Analyses the games without a verdict off the main actor, 200 at a time, newest first,
    // publishing each batch. One worker at a time; it picks up games that arrive meanwhile.
    private func analyseMissing() {
        guard verdictTask == nil else { return }
        let id = run
        let book = self.book
        verdictTask = Task {
            defer { if id == run { verdictTask = nil } }
            while id == run, !Task.isCancelled {
                let batch = Array(records.lazy.filter { self.verdicts[$0.id] == nil }.prefix(200))
                if batch.isEmpty { return }
                let done = await Task.detached(priority: .userInitiated) {
                    batch.map { GameInsights.verdict($0.input, book) }
                }.value
                guard id == run, !Task.isCancelled else { return }
                for v in done { verdicts[v.id] = v }
                updateSummary()
            }
        }
    }

    // Adds the holes newer than `through`, unless the learner unlinked (or switched) while the
    // games loaded, and says what changed in Review (the web's addHoles and changes).
    private func addHoles(_ games: [GameRecord], _ username: String) -> Marked {
        let store = ProgressStore.shared
        guard let link = store.chessCom, link.username?.lowercased() == username.lowercased(),
            let newest = games.map(\.endTime).max(), link.through.map({ newest > $0 }) ?? true
        else { return Marked() }
        for g in games where verdicts[g.id] == nil {
            verdicts[g.id] = GameInsights.verdict(g.input, book)
        }
        let list = games.compactMap { verdicts[$0.id] }
        let spots = GameInsights.newHoleSpots(list, book, since: link.through)
        let before = Dictionary(
            store.troubleSpots().map { ("\($0.key)\n\($0.ply)", $0.mark.misses) },
            uniquingKeysWith: { a, _ in a })
        store.addGameHoles(spots, through: newest)
        var out = Marked()
        for s in store.troubleSpots() {
            guard let was = before["\(s.key)\n\(s.ply)"] else {
                out.added += 1
                continue
            }
            if s.mark.misses > was { out.again += 1 }
        }
        return out
    }

    // Unlinking (or linking someone else) forgets the games shown.
    func forget() {
        reset()
    }

    private func reset() {
        loadTask?.cancel()
        nameTask?.cancel()
        cacheTask?.cancel()
        verdictTask?.cancel()
        verdictTask = nil
        loadTask = nil
        nameTask = nil
        cacheTask = nil
        run += 1
        player = nil
        records = []
        byId = [:]
        summary = nil
        verdicts = [:]
        names = [:]
        nameless = []
        finished = false
        holesDone = false
        marked = Marked()
        status = .loading(games: 0, oldest: nil)
        query = GamesQuery()
        wake()
    }

    // "2022-03" for the oldest game's month (UTC), or nil.
    static func oldestMonth(_ games: [GameRecord]) -> String? {
        games.map(\.endTime).min().map { String($0.prefix(7)) }
    }

    // MARK: - The list

    // The games the filters let through.
    var filtered: [GameRecord] {
        records.filter(matches)
    }

    private func matches(_ g: GameRecord) -> Bool {
        let v = verdicts[g.id]
        if let lesson = query.lesson, v?.slug != lesson { return false }
        if query.colour != .any && g.color.rawValue != query.colour.rawValue { return false }
        if query.time != .any && g.timeClass.rawValue != query.time.rawValue { return false }
        if let family = query.opening {
            guard let name = names[g.id], OpeningNames.family(of: name) == family else {
                return false
            }
        }
        switch query.result {
        case .all: return true
        case .wins: return g.result == .win
        case .losses: return g.result == .loss
        case .draws: return g.result == .draw
        case .left: return v?.leftBy == .you
        }
    }

    // A filter change starts again from the first page.
    func filter(_ change: (inout GamesQuery) -> Void) {
        var q = query
        change(&q)
        q.page = 1
        query = q
        nameMissing()
    }

    func goPage(_ page: Int, of pages: Int) {
        query.page = min(max(1, page), pages)
        nameMissing()
    }

    // "See these 4 games": every game in one of our openings.
    func seeOpening(_ slug: String) {
        query = GamesQuery(lesson: slug)
        nameMissing()
    }

    // The Opening filter's choices: the families named so far, most common first.
    var families: [(name: String, count: Int)] {
        var counts: [String: Int] = [:]
        for g in records {
            if let n = names[g.id] { counts[OpeningNames.family(of: n), default: 0] += 1 }
        }
        return counts.map { (name: $0.key, count: $0.value) }
            .sorted { $0.count != $1.count ? $0.count > $1.count : $0.name < $1.name }
    }

    // Some games aren't named yet (and can be).
    var naming: Bool {
        OpeningNames.shared != nil
            && records.contains { names[$0.id] == nil && !nameless.contains($0.id) }
    }

    // MARK: - Naming

    // Names the games that have no name yet, in the background: one worker, which takes the
    // page on screen first and then 40 games at a time, reading the list afresh for each batch.
    // So a progress report or a page change never restarts it; it just picks them up.
    private func nameMissing() {
        guard OpeningNames.shared != nil, showing > 0, nameTask == nil else { return }
        let id = run
        nameTask = Task { await nameLoop(id) }
    }

    private func nameLoop(_ id: Int) async {
        defer { if id == run { nameTask = nil } }
        guard let catalog = OpeningNames.shared else { return }
        let unnamed = { (g: GameRecord) in self.names[g.id] == nil && !self.nameless.contains(g.id)
        }
        while id == run, !Task.isCancelled {
            let page = pageGames.filter(unnamed)
            let batch = page.isEmpty ? Array(records.lazy.filter(unnamed).prefix(40)) : page
            if batch.isEmpty { return }
            let named = await Task.detached(priority: .utility) {
                batch.map { g -> (String, String?) in (g.id, Self.name(g, catalog)) }
            }.value
            guard id == run, !Task.isCancelled else { return }
            for (gid, name) in named {
                if let name { names[gid] = name } else { nameless.insert(gid) }
            }
        }
    }

    nonisolated static func name(_ g: GameRecord, _ catalog: OpeningNames) -> String? {
        guard let plies = GameReplay.replay(Array(g.sans.prefix(namePlies))) else { return nil }
        return catalog.openingOf(plies: plies, upTo: namePlies)?.name
    }

    // The page of games on screen.
    var pageGames: [GameRecord] {
        let all = filtered
        let pages = max(1, (all.count + Self.pageSize - 1) / Self.pageSize)
        let page = min(max(1, query.page), pages)
        return Array(all.dropFirst((page - 1) * Self.pageSize).prefix(Self.pageSize))
    }
}

// MARK: - Wording (the web's your-games.tsx, word for word)

@MainActor
enum GamesWords {
    // The status line: "Loaded 1,240 games back to March 2022", "All 3,108 games loaded.", …
    static func status(_ s: GamesStatus, hasData: Bool = true) -> String? {
        switch s {
        case .loading(let games, let oldest):
            return loaded(games, oldest) ?? "Reading your games…"
        case .error(let message, let games, let oldest):
            guard hasData, let loaded = loaded(games, oldest) else { return message }
            return "\(loaded). \(message)"
        case .empty:
            return "No standard games found on Chess.com for this account."
        case .done(let games, _):
            return games == 1
                ? "Your only game is loaded." : "All \(thousands(games)) games loaded."
        }
    }

    // "Loaded 1,240 games back to March 2022", or nil before there are any.
    static func loaded(_ games: Int, _ oldest: String?) -> String? {
        guard games > 0, let oldest else { return nil }
        let what = games == 1 ? "1 game" : "\(thousands(games)) games"
        return "Loaded \(what) back to \(monthName(oldest))"
    }

    // "Added 2 trouble spots to Review." / "Marked 1 trouble spot in Review again."
    static func marked(_ m: Marked) -> String? {
        if m.added > 0 && m.again > 0 {
            return
                "Added \(StatusText.plural(m.added, "trouble spot", "trouble spots")) to Review and marked \(m.again) again."
        }
        if m.added > 0 {
            return "Added \(StatusText.plural(m.added, "trouble spot", "trouble spots")) to Review."
        }
        if m.again > 0 {
            return
                "Marked \(StatusText.plural(m.again, "trouble spot", "trouble spots")) in Review again."
        }
        return nil
    }

    // "1,240", as the web's toLocaleString("en-GB").
    static func thousands(_ n: Int) -> String {
        n.formatted(.number.grouping(.automatic).locale(Locale(identifier: "en_GB")))
    }

    // "2022-03" -> "March 2022".
    static func monthName(_ month: String) -> String {
        let parts = month.split(separator: "-").compactMap { Int($0) }
        guard parts.count == 2, (1...12).contains(parts[1]) else { return month }
        let english = [
            "January", "February", "March", "April", "May", "June", "July", "August",
            "September", "October", "November", "December",
        ]
        return "\(english[parts[1] - 1]) \(parts[0])"
    }

    // "1 standard game, newest first." / "212 of 3,108 games, newest first."
    static func count(filtered: Int, total: Int) -> String {
        filtered == total
            ? "\(total == 1 ? "1 standard game" : "\(thousands(total)) standard games"), newest first."
            : "\(thousands(filtered)) of \(thousands(total)) games, newest first."
    }

    // "No losses with Black in blitz yet."
    static func empty(_ q: GamesQuery, lessonName: String?) -> String {
        let what: String =
            switch q.result {
            case .all: "No games"
            case .wins: "No wins"
            case .losses: "No losses"
            case .draws: "No draws"
            case .left: "No games where you left the line"
            }
        var parts = [what]
        if q.colour != .any { parts.append("with \(q.colour == .white ? "White" : "Black")") }
        switch q.time {
        case .any: break
        case .bullet: parts.append("in bullet")
        case .blitz: parts.append("in blitz")
        case .rapid: parts.append("in rapid")
        case .daily: parts.append("in daily chess")
        }
        if let opening = q.opening { parts.append("in the \(opening)") }
        if let lessonName, lessonName != q.opening { parts.append("in the \(lessonName)") }
        return "\(parts.joined(separator: " ")) yet."
    }
}
