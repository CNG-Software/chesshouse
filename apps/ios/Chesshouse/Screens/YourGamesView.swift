// "Your games" (the site's components/review/your-games.tsx): the learner links a Chess.com
// username, and the app reads their recent public games (Games/ChessComClient.swift), compares
// them with our lines as SAN text (Games/GameInsights.swift) and says, opening by opening, where
// they leave the line; below that, the games themselves, which open on the board
// (GameReplayView). Holes seen in at least two games become trouble spots
// (ProgressStore.addGameHoles), once each: `through` remembers the newest game already counted.
// The cached games paint at once and a quiet refresh follows, so the screen never opens on an
// empty spinner. Shown only when GamesConfig.enabled (off until Chess.com agrees in writing).
import Observation
import SwiftUI

// The games and their analysis, shared by this screen, the game viewer and the Progress tab's
// summary. Painting from the cache costs no request; every read from Chess.com is
// user-initiated: opening this screen (once per player per launch), Refresh, or pull to refresh.
@MainActor @Observable final class YourGamesModel {
    static let shared = YourGamesModel()

    // Whose games these are (lowercased).
    private(set) var player: String?
    private(set) var records: [GameRecord] = []
    private(set) var summary: GameSummary?
    private var verdicts: [String: GameVerdict] = [:]
    private(set) var refreshing = false
    private(set) var error: String?
    private(set) var updated: Date?  // the last refresh that worked
    private(set) var added = 0  // trouble spots the last refresh added
    // Bumped when a first refresh is cancelled, so the screen's task starts it again once the
    // screen is back.
    private(set) var interrupted = 0
    private var refreshed = false  // this launch has refreshed this player's games
    private var run = 0

    // Every line of every opening, in content order (ties break by it).
    let book = GameInsights.book(ContentStore.shared.openings)

    func summary(for username: String) -> GameSummary? {
        player == username.lowercased() ? summary : nil
    }

    func verdict(_ id: String) -> GameVerdict? { verdicts[id] }

    func record(_ id: String) -> GameRecord? { records.first { $0.id == id } }

    // The cached games for `username`, analysed, with no request (the Progress tab, and the
    // first paint here).
    func showCached(_ username: String) {
        let name = username.lowercased()
        guard player != name else { return }
        run += 1
        player = name
        refreshed = false
        refreshing = false
        error = nil
        updated = nil
        added = 0
        show(ChessComClient.cachedGames(username: username))
    }

    // Paints the cache, then refreshes once per launch unless asked again.
    func open(_ username: String) async {
        showCached(username)
        if !refreshed { await refresh(username) }
    }

    func refresh(_ username: String) async {
        showCached(username)
        run += 1
        let id = run
        refreshing = true
        error = nil
        let games: [GameRecord]
        do {
            games = try await ChessComClient.loadGames(username: username)
        } catch {
            guard id == run else { return }
            refreshing = false
            // Left the screen mid-read: keep what's shown, and read again next time.
            if error is CancellationError || Task.isCancelled {
                if !refreshed { interrupted += 1 }
                return
            }
            let message = (error as? ChessComError ?? .failed).errorDescription ?? ""
            self.error = message
            Announce.say(message)
            return
        }
        guard id == run else { return }
        refreshing = false
        refreshed = true
        updated = ProgressStore.shared.now()
        show(games)
        added = addHoles(games, username: username)
        Announce.say(
            added > 0
                ? "Added \(StatusText.plural(added, "trouble spot", "trouble spots")) to Review."
                : "Your games are up to date."
        )
    }

    private func show(_ games: [GameRecord]) {
        records = games
        let list = games.map { GameInsights.verdict($0.input, book) }
        verdicts = Dictionary(list.map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
        summary = games.isEmpty ? nil : GameInsights.summarise(list, book)
    }

    // Adds the new holes, unless the learner unlinked (or switched) while the read ran, and
    // says how many spots changed: several games can add to one spot, and spots only land on
    // lines the learner has studied.
    private func addHoles(_ games: [GameRecord], username: String) -> Int {
        let store = ProgressStore.shared
        guard let link = store.chessCom, link.username?.lowercased() == username.lowercased(),
            let newest = games.map(\.endTime).max(), link.through.map({ newest > $0 }) ?? true
        else { return 0 }
        let list = games.compactMap { verdicts[$0.id] }
        let spots = GameInsights.newHoleSpots(list, book, since: link.through)
        let before = Self.marks(store.troubleSpots())
        store.addGameHoles(spots, through: newest)
        let after = Self.marks(store.troubleSpots())
        return after.filter { before[$0.key] != $0.value }.count
    }

    private static func marks(_ spots: [TroubleSpot]) -> [String: TroubleMark] {
        Dictionary(
            spots.map { ("\($0.key)\n\($0.ply)", $0.mark) }, uniquingKeysWith: { a, _ in a })
    }

    // Unlinking (or linking someone else) forgets the games shown.
    func forget() {
        run += 1
        player = nil
        records = []
        summary = nil
        verdicts = [:]
        refreshing = false
        refreshed = false
        error = nil
        updated = nil
        added = 0
    }
}

struct YourGamesView: View {
    private let store = ProgressStore.shared

    var body: some View {
        Group {
            if let username = store.chessCom?.username {
                LinkedGames(username: username).id(username.lowercased())
            } else {
                LinkForm()
            }
        }
        .navigationTitle("Your games")
        .navigationBarTitleDisplayMode(.large)
    }
}

// MARK: - Linking

private struct LinkForm: View {
    @State private var name = ""
    @State private var busy = false
    @State private var error: String?
    @FocusState private var focused: Bool

    var body: some View {
        List {
            Section {
                Text(
                    "Chesshouse reads your public Chess.com games and shows where you leave the lines you've learned."
                )
                .prose(19)
                .foregroundStyle(Color.ch(.foreground))
                .padding(.vertical, 6)
                .listRowBackground(Color.clear)
                .listRowInsets(EdgeInsets(top: 4, leading: 4, bottom: 4, trailing: 4))
            }
            Section {
                TextField("Chess.com username", text: $name)
                    .font(.ui(17, relativeTo: .body))
                    .textContentType(.username)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .submitLabel(.go)
                    .focused($focused)
                    .onSubmit { Task { await link() } }
                    .disabled(busy)
                    .frame(minHeight: 44)
                    .accessibilityIdentifier("chesscom-username")
                    .warmRow()
                if let error {
                    Text(error)
                        .font(.ui(15, relativeTo: .subheadline))
                        .foregroundStyle(Color.ch(.destructive))
                        .warmRow()
                }
            } header: {
                SectionHeading(title: "Chess.com username")
            }
            Section {
                Button {
                    Task { await link() }
                } label: {
                    HStack(spacing: 8) {
                        if busy { ProgressView().tint(Color.ch(.primaryForeground)) }
                        Text(busy ? "Checking" : "Link").frame(maxWidth: .infinity)
                    }
                }
                .buttonStyle(.primaryAction)
                .disabled(busy || trimmed.isEmpty)
                .listRowBackground(Color.clear)
                .listRowInsets(EdgeInsets(top: 4, leading: 0, bottom: 4, trailing: 0))
                .accessibilityIdentifier("chesscom-link")
            }
        }
        .warmList()
        .onAppear { focused = true }
    }

    private var trimmed: String { name.trimmingCharacters(in: .whitespacesAndNewlines) }

    private func link() async {
        let username = trimmed
        guard !busy, !username.isEmpty else { return }
        busy = true
        error = nil
        defer { busy = false }
        do {
            if try await ChessComClient.checkUser(username) {
                YourGamesModel.shared.forget()
                ProgressStore.shared.linkChessCom(username)
            } else {
                error = ChessComError.notFound.errorDescription
            }
        } catch {
            self.error = (error as? ChessComError ?? .failed).errorDescription
        }
        if let error { Announce.say(error) }
    }
}

// MARK: - Linked

private struct LinkedGames: View {
    let username: String
    private let model = YourGamesModel.shared
    @State private var confirming = false
    @State private var filter: GameFilter = .all
    @State private var opening: String?  // a slug: only this opening's games
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        ScrollViewReader { proxy in
            List {
                Section {
                    VStack(alignment: .leading, spacing: 12) {
                        Text(
                            "Your Chess.com games, as \(Text(username).foregroundStyle(Color.ch(.foreground)))"
                        )
                        .font(.ui(16, relativeTo: .callout))
                        .foregroundStyle(Color.ch(.mutedForeground))
                        ActionRow {
                            Button("Refresh") { Task { await model.refresh(username) } }
                                .buttonStyle(.secondaryAction)
                                .disabled(model.refreshing)
                                .accessibilityIdentifier("chesscom-refresh")
                            Button("Unlink") { confirming = true }
                                .buttonStyle(.secondaryAction)
                                .accessibilityIdentifier("chesscom-unlink")
                        }
                    }
                    .listRowBackground(Color.clear)
                    .listRowInsets(EdgeInsets(top: 4, leading: 4, bottom: 4, trailing: 4))
                }
                StatusSection(username: username)
                if let summary = model.summary {
                    InsightSections(summary: summary) { slug in
                        opening = slug
                        filter = .all
                        withAnimation(reduceMotion ? nil : .default) {
                            proxy.scrollTo(RecentGamesSection.anchor, anchor: .top)
                        }
                    }
                }
                if !model.records.isEmpty {
                    RecentGamesSection(filter: $filter, opening: $opening)
                }
            }
            .warmList()
        }
        .refreshable { await model.refresh(username) }
        .task(id: model.interrupted) { await model.open(username) }
        .confirmationDialog(
            "Unlink \(username)?", isPresented: $confirming, titleVisibility: .visible
        ) {
            Button("Unlink", role: .destructive) {
                model.forget()
                ProgressStore.shared.linkChessCom(nil)
            }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("Trouble spots already added to Review stay.")
        }
    }
}

// Where the games stand: reading, failed, up to date, and any trouble spots just added.
private struct StatusSection: View {
    let username: String
    private let model = YourGamesModel.shared

    var body: some View {
        Section {
            content
                .padding(.vertical, 4)
                .listRowBackground(Color.clear)
                .listRowInsets(EdgeInsets(top: 4, leading: 4, bottom: 4, trailing: 4))
        }
    }

    @ViewBuilder private var content: some View {
        let empty = model.records.isEmpty
        // Before the first read starts there's nothing to say yet either.
        if empty && (model.refreshing || (model.updated == nil && model.error == nil)) {
            HStack(spacing: 10) {
                ProgressView()
                Text("Reading your games")
                    .font(.ui(16, relativeTo: .callout))
                    .foregroundStyle(Color.ch(.mutedForeground))
            }
            .frame(minHeight: 44)
            .accessibilityElement(children: .combine)
        } else if empty, let error = model.error {
            Text(error)
                .font(.ui(16, relativeTo: .callout))
                .foregroundStyle(Color.ch(.destructive))
        } else if empty {
            Text("No standard games found in your recent months.")
                .font(.ui(16, relativeTo: .callout))
                .foregroundStyle(Color.ch(.mutedForeground))
        } else {
            VStack(alignment: .leading, spacing: 4) {
                Text(
                    "From your last \(StatusText.plural(model.records.count, "standard game", "standard games")). \(freshness)"
                )
                .font(.ui(16, relativeTo: .callout))
                .foregroundStyle(Color.ch(.mutedForeground))
                if let error = model.error {
                    Text(error)
                        .font(.ui(15, relativeTo: .subheadline))
                        .foregroundStyle(Color.ch(.destructive))
                }
                if model.added > 0 {
                    Button {
                        AppRouter.shared.showReview()
                    } label: {
                        Text(
                            "Added \(StatusText.plural(model.added, "trouble spot", "trouble spots")) to Review."
                        )
                        .font(.ui(16, relativeTo: .callout, weight: .medium))
                        .foregroundStyle(Color.ch(.primary))
                        .frame(minHeight: 44, alignment: .leading)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityHint("Opens Review")
                }
            }
        }
    }

    // "Updating", "Updated just now", "Updated 5 minutes ago", or nothing for a cached paint
    // that hasn't been refreshed.
    private var freshness: String {
        if model.refreshing { return "Updating." }
        guard let updated = model.updated else { return "" }
        let now = Clock.shared.now
        if now.timeIntervalSince(updated) < 60 { return "Updated just now." }
        return "Updated \(Relative.phrase(updated, now: now))."
    }
}

// "What to work on": the opening sentences, and the games outside our openings.
private struct InsightSections: View {
    let summary: GameSummary
    let seeGames: (String) -> Void

    var body: some View {
        if summary.openings.isEmpty {
            Section {
                Text(
                    "None of these games reached an opening you can learn here, on the side you played."
                )
                .font(.ui(16, relativeTo: .callout))
                .foregroundStyle(Color.ch(.mutedForeground))
                .warmRow()
            } header: {
                SectionHeading(title: "What to work on")
            }
        } else {
            Section {
                ForEach(summary.openings, id: \.slug) { o in
                    OpeningInsightRow(insight: o, seeGames: seeGames)
                }
            } header: {
                SectionHeading(title: "What to work on")
            } footer: {
                if summary.outside > 0 {
                    Text(
                        summary.outside == 1
                            ? "1 game was in an opening Chesshouse doesn't teach yet."
                            : "\(summary.outside) games were in openings Chesshouse doesn't teach yet."
                    )
                    .font(.ui(14, relativeTo: .footnote))
                    .foregroundStyle(Color.ch(.mutedForeground))
                    .padding(.top, 6)
                }
            }
        }
    }
}

// MARK: - Recent games

enum GameFilter: String, CaseIterable, Identifiable {
    case all = "All"
    case losses = "Losses"
    case leftLine = "Left the line"
    var id: Self { self }
}

// The games, newest first, filtered; each opens on the board.
private struct RecentGamesSection: View {
    static let anchor = "recent-games"
    @Binding var filter: GameFilter
    @Binding var opening: String?
    private let model = YourGamesModel.shared

    var body: some View {
        let shown = model.records.filter(keep)
        Section {
            VStack(alignment: .leading, spacing: 10) {
                Picker("Show", selection: $filter) {
                    ForEach(GameFilter.allCases) { Text($0.rawValue).tag($0) }
                }
                .pickerStyle(.segmented)
                .frame(minHeight: 44)
                if let opening, let name = ContentStore.shared.opening(opening)?.name {
                    Button {
                        self.opening = nil
                    } label: {
                        HStack(spacing: 6) {
                            Text(name)
                            Image(systemName: "xmark")
                                .font(.system(size: 12, weight: .semibold))
                                .accessibilityHidden(true)
                        }
                        .font(.ui(15, relativeTo: .subheadline, weight: .medium))
                        .foregroundStyle(Color.ch(.foreground))
                        .padding(.horizontal, 14)
                        .frame(minHeight: 44)
                        .background(Color.ch(.muted), in: Capsule())
                        .contentShape(Capsule())
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("Only the \(name)")
                    .accessibilityHint("Shows every opening again")
                }
            }
            .listRowBackground(Color.clear)
            .listRowInsets(EdgeInsets(top: 4, leading: 0, bottom: 8, trailing: 0))
            .id(Self.anchor)
            if shown.isEmpty {
                Text(emptyText)
                    .font(.ui(16, relativeTo: .callout))
                    .foregroundStyle(Color.ch(.mutedForeground))
                    .frame(minHeight: 44, alignment: .leading)
                    .warmRow()
            } else {
                ForEach(shown) { g in
                    GameRow(game: g, verdict: model.verdict(g.id))
                }
            }
        } header: {
            SectionHeading(title: "Recent games")
        }
    }

    private func keep(_ g: GameRecord) -> Bool {
        let v = model.verdict(g.id)
        if let opening, v?.slug != opening { return false }
        switch filter {
        case .all: return true
        case .losses: return g.result == .loss
        case .leftLine: return v?.leftBy == .you
        }
    }

    private var emptyText: String {
        let name = opening.flatMap { ContentStore.shared.opening($0)?.name }
        switch (filter, name) {
        case (.all, let name?): return "No games in the \(name) yet."
        case (.losses, let name?): return "No losses in the \(name) in your recent games."
        case (.leftLine, let name?):
            return "You didn't leave the line in the \(name) in your recent games."
        case (.all, nil): return "No games yet."
        case (.losses, nil): return "No losses in your recent games."
        case (.leftLine, nil): return "You didn't leave the line in your recent games."
        }
    }
}

// One game: how it went, against whom, in which opening, where it left the line, and when.
private struct GameRow: View {
    let game: GameRecord
    let verdict: GameVerdict?
    @Environment(Navigator.self) private var nav

    var body: some View {
        Button {
            nav.push(.chessComGame(game.id))
        } label: {
            HStack(spacing: 10) {
                VStack(alignment: .leading, spacing: 3) {
                    HStack(alignment: .firstTextBaseline) {
                        Text(GameText.result(game))
                            .font(.ui(17, relativeTo: .body, weight: .medium))
                            .foregroundStyle(Color.ch(.foreground))
                        Spacer(minLength: 8)
                        Text(GameText.whenPlayed(game.endTime, now: Clock.shared.now))
                            .font(.ui(14, relativeTo: .footnote))
                            .foregroundStyle(Color.ch(.faintForeground))
                    }
                    Text("Against \(GameText.player(game.opponent))")
                        .font(.ui(15, relativeTo: .subheadline))
                        .foregroundStyle(Color.ch(.mutedForeground))
                    Text(GameText.opening(verdict))
                        .font(.ui(15, relativeTo: .subheadline))
                        .foregroundStyle(Color.ch(.mutedForeground))
                    if let exit = GameText.exit(verdict) {
                        Text(exit)
                            .font(
                                .ui(
                                    15, relativeTo: .subheadline,
                                    weight: verdict?.leftBy == .you ? .medium : .regular)
                            )
                            .foregroundStyle(
                                verdict?.leftBy == .you
                                    ? Color.ch(.foreground) : Color.ch(.faintForeground))
                    }
                    Text(GameText.timeClass(game))
                        .font(.ui(14, relativeTo: .footnote))
                        .foregroundStyle(Color.ch(.faintForeground))
                }
                Image(systemName: "chevron.right")
                    .font(.system(size: 13, weight: .semibold))
                    .foregroundStyle(Color.ch(.faintForeground))
                    .accessibilityHidden(true)
            }
            .padding(.vertical, 4)
            .frame(minHeight: 44)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .combine)
        .accessibilityHint("Opens the game on the board")
        .warmRow()
    }
}

// MARK: - Game wording (shared with GameReplayView)

@MainActor
enum GameText {
    // "Lost on time", "Won by checkmate", "Drew by repetition": the result in words, never
    // colour alone (the web's resultWords). A win or loss names only a decisive ending, a draw
    // only a drawn one; anything else is the bare verb.
    static func result(_ g: GameRecord) -> String {
        switch (g.result, g.how) {
        case (.win, .checkmate): "Won by checkmate"
        case (.win, .resignation): "Won by resignation"
        case (.win, .time): "Won on time"
        case (.win, .abandonment): "Won by abandonment"
        case (.win, _): "Won"
        case (.loss, .checkmate): "Lost by checkmate"
        case (.loss, .resignation): "Lost by resignation"
        case (.loss, .time): "Lost on time"
        case (.loss, .abandonment): "Lost by abandonment"
        case (.loss, _): "Lost"
        case (.draw, .agreement): "Drew by agreement"
        case (.draw, .repetition): "Drew by repetition"
        case (.draw, .stalemate): "Drew by stalemate"
        case (.draw, .insufficient): "Drew by insufficient material"
        case (.draw, .fiftyMove): "Drew by the 50-move rule"
        case (.draw, _): "Drew"
        }
    }

    // "opp (1250)", or the name alone without a rating.
    static func player(_ p: GamePlayer) -> String {
        p.rating.map { "\(p.name) (\($0))" } ?? p.name
    }

    // "Bullet", "Blitz", "Rapid", "Daily", or "Game" for anything else (the web's words).
    static func timeClass(_ g: GameRecord) -> String {
        switch g.timeClass {
        case .bullet: "Bullet"
        case .blitz: "Blitz"
        case .rapid: "Rapid"
        case .daily: "Daily"
        case .other: "Game"
        }
    }

    // "today", "yesterday", "3 days ago", "2 weeks ago", then the date ("4 Nov", "4 Nov 2025"),
    // like the web's whenPlayed.
    static func whenPlayed(_ iso: String, now: Date) -> String {
        guard let then = ISODate.parse(iso) else { return "" }
        let cal = Calendar.current
        let days =
            cal.dateComponents(
                [.day], from: cal.startOfDay(for: then), to: cal.startOfDay(for: now)
            )
            .day ?? 0
        if days <= 0 { return "today" }
        if days == 1 { return "yesterday" }
        if days < 7 { return "\(days) days ago" }
        if days < 28 { return days / 7 == 1 ? "a week ago" : "\(days / 7) weeks ago" }
        let sameYear = cal.component(.year, from: then) == cal.component(.year, from: now)
        return then.formatted(
            sameYear
                ? .dateTime.day().month(.abbreviated) : .dateTime.day().month(.abbreviated).year())
    }

    static func opening(_ v: GameVerdict?) -> String {
        guard let slug = v?.slug, let o = ContentStore.shared.opening(slug) else {
            return "Opening Chesshouse doesn't teach"
        }
        return o.name
    }

    // "Left the line at move 6", or the opponent's exit, quieter.
    static func exit(_ v: GameVerdict?) -> String? {
        guard let v, let ply = v.leftPly else { return nil }
        let move = InsightText.moveNo(ply)
        return v.leftBy == .you
            ? "Left the line at move \(move)" : "Your opponent left the book at move \(move)"
    }
}

// "5 minutes ago" (the system's wording, in full), for "Updated …".
@MainActor
enum Relative {
    private static let formatter: RelativeDateTimeFormatter = {
        let f = RelativeDateTimeFormatter()
        f.unitsStyle = .full
        return f
    }()

    static func phrase(_ date: Date, now: Date) -> String {
        formatter.localizedString(for: min(date, now), relativeTo: now)
    }
}

// One opening: the results, the most common hole with "Practise move N", and where opponents
// leave the line.
private struct OpeningInsightRow: View {
    let insight: OpeningInsight
    let seeGames: (String) -> Void
    @Environment(Navigator.self) private var nav

    var body: some View {
        let o = insight
        // Does the results sentence cover every game in this opening? Then "of them" in the hole
        // sentence means the same games.
        let of: HoleScope =
            o.games == 1 ? .only : o.games <= GameInsights.recent ? .them : .of(o.games)
        let hole = o.holes.first
        VStack(alignment: .leading, spacing: 10) {
            Button {
                nav.push(.opening(o.slug))
            } label: {
                Text(o.opening)
                    .font(.display(24, relativeTo: .title2, weight: .medium))
                    .foregroundStyle(Color.ch(.foreground))
                    .multilineTextAlignment(.leading)
                    .frame(minHeight: 44, alignment: .leading)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityAddTraits(.isHeader)
            .accessibilityHint("Opens the opening")
            FigurineText(size: 19, relativeTo: .body) { f in
                var text = Text(InsightText.results(o))
                if let hole { text = Text("\(text) \(InsightText.hole(hole, scope: of, f))") }
                return text
            }
            .prose(19)
            .foregroundStyle(Color.ch(.foreground))
            .fixedSize(horizontal: false, vertical: true)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(
                [InsightText.results(o), hole.map { InsightText.spokenHole($0, scope: of) }]
                    .compactMap { $0 }.joined(separator: " "))
            ActionRow {
                if let hole {
                    Button("Practise move \(InsightText.moveNo(hole.ply))") {
                        nav.push(.practice(hole.lineKey, ply: hole.ply))
                    }
                    .buttonStyle(.secondaryAction)
                    .accessibilityLabel(
                        "Practise move \(InsightText.moveNo(hole.ply)) of the \(o.opening)")
                }
                Button(o.games == 1 ? "See this game" : "See these \(o.games) games") {
                    seeGames(o.slug)
                }
                .buttonStyle(.secondaryAction)
                .accessibilityHint("Shows only the \(o.opening) in your recent games")
            }
            ForEach(Array(o.opponentExits.prefix(2).enumerated()), id: \.offset) { _, exit in
                ExitLine(exit: exit)
            }
        }
        .padding(.vertical, 8)
        .warmRow()
    }
}

// "Your opponents left the line with 3.exd5 in 5 games." (No sideline link: a sideline that
// covers the opponent's move keeps the game in book, so an exit never has one.)
private struct ExitLine: View {
    let exit: OpponentExit

    var body: some View {
        FigurineText(size: 15, relativeTo: .subheadline) { f in
            Text(
                "Your opponents left the line with \(InsightText.numbered(exit.ply, exit.playedSan, f)) in \(StatusText.plural(exit.count, "game", "games"))."
            )
        }
        .font(.ui(15, relativeTo: .subheadline))
        .foregroundStyle(Color.ch(.mutedForeground))
        .fixedSize(horizontal: false, vertical: true)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(
            "Your opponents left the line with \(InsightText.spokenNumbered(exit.ply, exit.playedSan)) in \(StatusText.plural(exit.count, "game", "games"))."
        )
    }
}

// MARK: - Wording (the web's, word for word)

// What the results sentence before a hole covered: the opening's only game ("In it"), all its
// games ("In 6 of them"), or only the recent ones ("In 6 of your 14 games in it").
enum HoleScope {
    case only
    case them
    case of(Int)
}

@MainActor
enum InsightText {
    // A 0-based ply's move number: ply 0 is White's first move.
    static func moveNo(_ ply: Int) -> Int { ply / 2 + 1 }

    // "You've lost 8 of your last 10 games in the Caro-Kann Defense."
    static func results(_ o: OpeningInsight) -> String {
        let place = "in the \(o.opening)"
        if o.games > GameInsights.recent {
            let r = o.recent
            return r.losses > 0
                ? "You've lost \(r.losses) of your last \(r.games) games \(place)."
                : "You haven't lost any of your last \(r.games) games \(place)."
        }
        if o.games == 1 {
            let what = o.wins > 0 ? "won" : o.draws > 0 ? "drew" : "lost"
            return "You \(what) your only game \(place)."
        }
        if o.losses > 0 { return "You've lost \(o.losses) of your \(o.games) games \(place)." }
        if o.draws == 0 { return "You've won all \(o.games) of your games \(place)." }
        if o.wins == 0 { return "You've drawn all \(o.games) of your games \(place)." }
        return "You've won \(o.wins) and drawn \(o.draws) of your \(o.games) games \(place)."
    }

    // "In 6 of them you left the line at move 9: you played 9...h6, where the line plays
    // 9...♘d7." The scope says what the sentence before covered.
    static func hole(_ h: Hole, scope: HoleScope, _ f: Figurine) -> Text {
        let expected = numbered(h.ply, h.expectedSan, f).foregroundStyle(Color.ch(.primary))
        return Text(
            "\(lead(h, scope)) you left the line at move \(moveNo(h.ply)): you played \(numbered(h.ply, h.playedSan, f)), where the line plays \(expected)."
        )
    }

    static func spokenHole(_ h: Hole, scope: HoleScope) -> String {
        "\(lead(h, scope)) you left the line at move \(moveNo(h.ply)): you played \(spokenNumbered(h.ply, h.playedSan)), where the line plays \(spokenNumbered(h.ply, h.expectedSan))."
    }

    private static func lead(_ h: Hole, _ scope: HoleScope) -> String {
        switch scope {
        case .only: "In it"
        case .them: h.count == 1 ? "In one of them" : "In \(h.count) of them"
        case .of(let games): "In \(h.count) of your \(games) games in it"
        }
    }

    // "9.♘f3" or "9...h6".
    static func numbered(_ ply: Int, _ san: String, _ f: Figurine) -> Text {
        Text("\(Text(verbatim: "\(moveNo(ply))\(ply % 2 == 0 ? "." : "...")"))\(f.move(san))")
    }

    static func spokenNumbered(_ ply: Int, _ san: String) -> String {
        "\(moveNo(ply))\(ply % 2 == 0 ? "." : "...") \(san)"
    }
}
