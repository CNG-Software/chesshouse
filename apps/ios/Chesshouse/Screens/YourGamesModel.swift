// The state behind "Your games" (Screens/YourGamesView.swift), shared by the Games tab's
// list and game viewer: the learner's whole Chess.com history, its analysis, their record, the
// Lichess opening name and row board of each game, and the list's page and filters (the web keeps
// those in the address; here they live as long as the app, so Back from a game lands where it
// left).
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
    var lesson: String? = nil  // one of our openings, by slug ("See all your games")

    // Whether anything narrows the list ("Clear filters").
    var filtered: Bool {
        var q = self
        q.page = 1
        return q != GamesQuery()
    }
}

// A row's small board: the position GameReplay.thumbPly picks, or no position when the game's
// moves can't be read.
struct GameThumb: Equatable, Sendable {
    let fen: String?
}

@MainActor @Observable final class YourGamesModel {
    static let shared = YourGamesModel()

    static let pageSize = 20
    // A game's name is the deepest named position in its first 36 plies (the web's NAME_PLIES).
    nonisolated static let namePlies = 36

    // Whose games these are, and how reading them is going (GamesLoad says which answers count).
    private var state = GamesLoad()
    var status: GamesStatus { state.status }
    // This launch has read the whole history, so nothing older is on its way.
    var finished: Bool { state.finished }
    // The load gave up before it had read them all.
    var missingOlder: Bool { state.failed && !state.finished }
    private(set) var records: [GameRecord] = []
    private(set) var summary: GameSummary?
    var query = GamesQuery()
    // Lichess names by game id; a game named without a match is in `nameless`.
    private(set) var names: [String: String] = [:]
    private var nameless: Set<String> = []
    // The learner's record. Best and worst opening only once every game is loaded and named, or
    // the load failed and the games saved on this phone are named (`partial`).
    private(set) var tally: GamesRecord?
    private(set) var partial = false
    private(set) var thumbs: [String: GameThumb] = [:]  // by id, for the pages seen so far

    private var verdicts: [String: GameVerdict] = [:]  // by id; a game is analysed once
    private var byId: [String: GameRecord] = [:]
    private var loadTask: Task<Void, Never>?
    private let namer = SingleWorker()
    private let analyser = SingleWorker()
    private var cacheTask: Task<Void, Never>?
    private var holesDone = false  // this run has added the holes
    private var marked = Marked()
    private var showing = 0  // Your games screens on screen
    private var waiters: [CheckedContinuation<Void, Never>] = []

    // Every line of every opening, in content order (ties break by it).
    let book = GameInsights.book(ContentStore.shared.openings)

    func verdict(_ id: String) -> GameVerdict? { verdicts[id] }

    func record(_ id: String) -> GameRecord? { byId[id] }

    var loading: Bool {
        if case .loading = status { return loadTask != nil }
        return false
    }

    // MARK: - Loading

    // The cached games for `username`, analysed, with no request: the first paint. Reads the
    // cache off the main thread.
    private func showCached(_ username: String) {
        guard state.player != username.lowercased() else { return }
        reset()
        _ = state.link(username)
        cacheTask = Task {
            let cached = await ChessComClient.cachedGames(username: username)
            // The run that asks Chess.com has begun by now, and may even have failed.
            guard !Task.isCancelled, !cached.isEmpty,
                state.takesSaved(of: username, shown: records.count)
            else { return }
            state.saved(games: cached.count, oldest: Self.oldestMonth(cached))
            show(cached)
        }
    }

    // A Your games screen appeared: paint the cache, and read the rest of the history unless
    // this launch already did.
    func appeared(_ username: String) {
        showing += 1
        showCached(username)
        if !finished && loadTask == nil { start(username) }
        // Leaving stopped these too.
        analyseMissing()
        nameMissing()
    }

    // One went away. The load stops once none is left (a second's grace covers the push from
    // the list to a game, which hides one screen just before showing the next).
    func disappeared() {
        showing = max(0, showing - 1)
        let id = state.run
        Task {
            try? await Task.sleep(for: .seconds(1))
            guard id == state.run, showing == 0 else { return }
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
        holesDone = false
        marked = Marked()
        let id = state.begin(games: records.count, oldest: Self.oldestMonth(records))
        loadTask = Task { await load(username, id) }
        // The games already here don't wait for this run, which may fail.
        analyseMissing()
        nameMissing()
    }

    private func load(_ username: String, _ id: Int) async {
        defer {
            if id == state.run {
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
            guard id == state.run else { return }
            let message = (error as? ChessComError ?? .failed).errorDescription ?? ""
            state.fail(message, games: records.count, oldest: Self.oldestMonth(records))
            updateTally()
            Announce.say(message)
            return
        }
        guard id == state.run, !Task.isCancelled else { return }
        state.finish(games: games.count, marked: marked)
        show(games)
        Announce.say(GamesWords.status(status) ?? "")
    }

    private func progress(_ p: ChessComClient.LoadProgress, _ id: Int, _ username: String) {
        guard id == state.run, !Task.isCancelled else { return }
        state.progress(games: p.games.count, oldest: p.oldest)
        show(p.games)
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
        analyser.cancel()
        namer.cancel()
        state.stop()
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
        updateTally()
        nameMissing()
    }

    private static let inlineVerdicts = 60

    // What the record can say about the best and worst openings: waiting for games, then for their
    // names, ready (there may be none yet), or the catalog of names is missing.
    enum OpeningsState { case loading, naming, ready, unnamed }
    var openingsState: OpeningsState {
        if OpeningNames.shared == nil { return .unnamed }
        if tally?.best != nil || (state.settled && !naming) { return .ready }
        return state.settled ? .naming : .loading
    }

    // The record over every game known so far. The openings wait until the whole history is
    // loaded (or the load failed) and named, so best and worst don't flicker as names arrive;
    // until then the last settled ones stay, as during a refresh.
    private func updateTally() {
        guard !records.isEmpty else {
            tally = nil
            partial = false
            return
        }
        let whole = state.settled && !naming
        var next = GameInsights.record(
            records.map { g in
                RecordGame(
                    color: g.color, result: g.result,
                    family: whole ? names[g.id].map(OpeningNames.family(of:)) : nil)
            })
        if whole {
            partial = !finished
        } else {
            if state.failed { partial = !finished }
            next.best = tally?.best
            next.worst = tally?.worst
        }
        tally = next
    }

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
        guard !analyser.running else { return }
        let book = self.book
        analyser.start { live in
            while live() {
                let batch = Array(
                    self.records.lazy.filter { self.verdicts[$0.id] == nil }.prefix(200))
                if batch.isEmpty { return }
                let done = await Task.detached(priority: .userInitiated) {
                    batch.map { GameInsights.verdict($0.input, book) }
                }.value
                guard live() else { return }
                for v in done { self.verdicts[v.id] = v }
                self.updateSummary()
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
        cacheTask?.cancel()
        analyser.cancel()
        namer.cancel()
        loadTask = nil
        cacheTask = nil
        state.forget()
        records = []
        byId = [:]
        summary = nil
        tally = nil
        partial = false
        thumbs = [:]
        verdicts = [:]
        names = [:]
        nameless = []
        holesDone = false
        marked = Marked()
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

    // Exactly these filters, from the first page: a line of the record, "See all your games", or
    // none at all ("Clear filters").
    func show(only query: GamesQuery) {
        self.query = query
        nameMissing()
    }

    // The games beside `id` as the list has them, newest first: "Newer game" and "Older game"
    // follow its filters, or the whole history when the filters leave this game out.
    func neighbours(of id: String) -> (newer: String?, older: String?) {
        var list = filtered
        if !list.contains(where: { $0.id == id }) { list = records }
        guard let i = list.firstIndex(where: { $0.id == id }) else { return (nil, nil) }
        return (i > 0 ? list[i - 1].id : nil, i + 1 < list.count ? list[i + 1].id : nil)
    }

    // "No losses with Black in blitz yet.", or what that "no" rests on while older games may still
    // come (the web's emptyText).
    func emptyText(lessonName: String?) -> String {
        if let opening = query.opening {
            if OpeningNames.shared == nil {
                return
                    "Couldn't load the opening names, so your games can't be filtered by opening."
            }
            if naming { return "Looking for your games in the \(opening)…" }
        }
        let none = GamesWords.none(query, lessonName: lessonName)
        if !finished {
            return missingOlder
                ? "\(none) among the games saved on this phone."
                : "\(none) so far. Still loading older games…"
        }
        // These two filters read the verdicts, which follow the games.
        let compared = query.lesson != nil || query.result == .left
        if compared && records.contains(where: { verdicts[$0.id] == nil }) {
            return "\(none) so far."
        }
        return "\(none) yet."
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
        guard let catalog = OpeningNames.shared, showing > 0 else { return }
        namer.start { live in await self.nameLoop(catalog, live) }
    }

    private func nameLoop(_ catalog: OpeningNames, _ live: @MainActor () -> Bool) async {
        let unnamed = { (g: GameRecord) in self.names[g.id] == nil && !self.nameless.contains(g.id)
        }
        while live() {
            let page = pageGames.filter(unnamed)
            let batch = page.isEmpty ? Array(records.lazy.filter(unnamed).prefix(40)) : page
            if batch.isEmpty {
                updateTally()
                return
            }
            let named = await Task.detached(priority: .utility) {
                batch.map { g -> (String, String?) in (g.id, Self.name(g, catalog)) }
            }.value
            guard live() else { return }
            for (gid, name) in named {
                if let name { names[gid] = name } else { nameless.insert(gid) }
            }
        }
    }

    nonisolated static func name(_ g: GameRecord, _ catalog: OpeningNames) -> String? {
        guard let plies = GameReplay.replay(Array(g.sans.prefix(namePlies))) else { return nil }
        return catalog.openingOf(plies: plies, upTo: namePlies)?.name
    }

    // MARK: - Row boards

    // The games on screen still without their small board. One waits for its verdict, which says
    // where it left our line.
    var undrawn: [String] {
        pageGames.map(\.id).filter { thumbs[$0] == nil && verdicts[$0] != nil }
    }

    // Draws them, off the main actor: only ever the page on screen.
    func drawThumbs() async {
        let who = state.player
        let todo = undrawn.compactMap { id in byId[id].map { ($0, verdicts[id]?.leftPly) } }
        guard !todo.isEmpty else { return }
        let catalog = OpeningNames.shared
        let drawn = await Task.detached(priority: .userInitiated) {
            todo.map { g, left in (g.id, Self.thumb(g.sans, leftPly: left, catalog)) }
        }.value
        guard who == state.player else { return }
        for (id, thumb) in drawn { thumbs[id] = thumb }
    }

    nonisolated private static func thumb(_ sans: [String], leftPly: Int?, _ catalog: OpeningNames?)
        -> GameThumb
    {
        // The name is looked for only when the exit doesn't decide it, and as the list names a
        // game: within its first 36 plies.
        let named =
            leftPly == nil
            ? GameReplay.replay(Array(sans.prefix(namePlies)))
                .flatMap { catalog?.openingOf(plies: $0, upTo: namePlies)?.ply } : nil
        let ply = GameReplay.thumbPly(total: sans.count, leftPly: leftPly, namedPly: named)
        guard let plies = GameReplay.replay(Array(sans.prefix(ply))) else {
            return GameThumb(fen: nil)
        }
        return GameThumb(fen: plies.last?.fen ?? GameReplay.startFen)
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

    // "612 wins, 58 draws, 534 losses".
    static func tally(_ t: Tally) -> String {
        if t.games == 0 { return "No games" }
        func n(_ count: Int, _ one: String, _ many: String) -> String {
            "\(thousands(count)) \(count == 1 ? one : many)"
        }
        return [
            n(t.wins, "win", "wins"), n(t.draws, "draw", "draws"), n(t.losses, "loss", "losses"),
        ].joined(separator: ", ")
    }

    // "14 of 20 points", "14½ of 20 points": a win is a point, a draw half of one.
    static func points(_ o: OpeningRecord) -> String {
        let whole = o.wins + o.draws / 2
        let score =
            o.draws % 2 == 0
            ? thousands(whole) : whole == 0 ? "\u{BD}" : "\(thousands(whole))\u{BD}"
        return "\(score) of \(thousands(o.games)) points"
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

    // "No losses with Black in blitz"
    static func none(_ q: GamesQuery, lessonName: String?) -> String {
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
        return parts.joined(separator: " ")
    }
}
