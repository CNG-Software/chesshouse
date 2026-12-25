// "Your games" (the site's components/review/your-games.tsx): the learner links a Chess.com
// username, and the app reads their whole public history (Games/ChessComClient.swift), compares
// the games with our lines as SAN text (Games/GameInsights.swift) and shows two things: what to
// work on, opening by opening (the newest 100 games), and every game, 20 to a page with filters,
// each opening on the board (GameReplayView). The state, the background load and the lazy
// Lichess names live in YourGamesModel. Shown only when GamesConfig.enabled (off until
// Chess.com agrees in writing).
import Observation
import SwiftUI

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
                                .disabled(model.loading)
                                .accessibilityIdentifier("chesscom-refresh")
                            Button("Unlink") { confirming = true }
                                .buttonStyle(.secondaryAction)
                                .accessibilityIdentifier("chesscom-unlink")
                        }
                    }
                    .listRowBackground(Color.clear)
                    .listRowInsets(EdgeInsets(top: 4, leading: 4, bottom: 4, trailing: 4))
                }
                StatusSection()
                if let summary = model.summary {
                    InsightSections(summary: summary) { slug in
                        model.seeOpening(slug)
                        scroll(proxy)
                    }
                    AllGamesSection { scroll(proxy) }
                }
            }
            .warmList()
        }
        .refreshable { await model.refresh(username) }
        .onAppear { model.appeared(username) }
        .onDisappear { model.disappeared() }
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

    private func scroll(_ proxy: ScrollViewProxy) {
        withAnimation(reduceMotion ? nil : .default) {
            proxy.scrollTo(AllGamesSection.anchor, anchor: .top)
        }
    }
}

// One quiet line for the load: "Loaded 1,240 games back to March 2022", "All 3,108 games
// loaded.", an error, and what the holes changed in Review. VoiceOver hears the end and errors
// (YourGamesModel announces them), not every month.
private struct StatusSection: View {
    private let model = YourGamesModel.shared

    var body: some View {
        let hasData = !model.records.isEmpty
        let status = model.status
        Section {
            VStack(alignment: .leading, spacing: 4) {
                HStack(spacing: 10) {
                    if model.loading && !hasData { ProgressView() }
                    Text(GamesWords.status(status, hasData: hasData) ?? "")
                        .font(.ui(15, relativeTo: .subheadline).monospacedDigit())
                        .foregroundStyle(
                            isError(status) && !hasData
                                ? Color.ch(.destructive) : Color.ch(.mutedForeground)
                        )
                        .fixedSize(horizontal: false, vertical: true)
                }
                if case .done(_, let marked) = status, let text = GamesWords.marked(marked) {
                    Button {
                        AppRouter.shared.showReview()
                    } label: {
                        Text(text)
                            .font(.ui(15, relativeTo: .subheadline, weight: .medium))
                            .foregroundStyle(Color.ch(.primary))
                            .frame(minHeight: 44, alignment: .leading)
                            .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityHint("Opens Review")
                }
            }
            .frame(minHeight: 44, alignment: .leading)
            .listRowBackground(Color.clear)
            .listRowInsets(EdgeInsets(top: 4, leading: 4, bottom: 4, trailing: 4))
        }
    }

    private func isError(_ s: GamesStatus) -> Bool {
        if case .error = s { return true }
        return false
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

// MARK: - All games

// Every game, newest first: the filters, a page of 20, and Newer / Older.
private struct AllGamesSection: View {
    static let anchor = "all-games"
    let onPage: () -> Void
    private let model = YourGamesModel.shared

    var body: some View {
        let total = model.records.count
        let filtered = model.filtered
        let pages = max(1, (filtered.count + YourGamesModel.pageSize - 1) / YourGamesModel.pageSize)
        let page = min(max(1, model.query.page), pages)
        let shown = Array(
            filtered.dropFirst((page - 1) * YourGamesModel.pageSize).prefix(
                YourGamesModel.pageSize))
        let lessonName = model.query.lesson.flatMap { ContentStore.shared.opening($0)?.name }
        Section {
            filters(lessonName)
            if shown.isEmpty {
                Text(
                    model.query.opening != nil && model.naming
                        ? "Looking for your games in the \(model.query.opening ?? "")…"
                        : GamesWords.empty(model.query, lessonName: lessonName)
                )
                .font(.ui(16, relativeTo: .callout))
                .foregroundStyle(Color.ch(.mutedForeground))
                .frame(minHeight: 44, alignment: .leading)
                .fixedSize(horizontal: false, vertical: true)
                .warmRow()
            } else {
                ForEach(shown) { g in
                    GameRow(game: g, verdict: model.verdict(g.id), name: model.names[g.id])
                }
                if pages > 1 { pager(page, pages) }
            }
        } header: {
            SectionHeading(
                title: "All games",
                subtitle: GamesWords.count(filtered: filtered.count, total: total)
            )
            .id(Self.anchor)
        }
    }

    // Result, Colour, Time control and Opening, as menu rows; "See these N games" adds the
    // opening chip.
    @ViewBuilder private func filters(_ lessonName: String?) -> some View {
        let q = model.query
        Picker("Result", selection: binding(\.result)) {
            ForEach(GamesQuery.Result.allCases) { Text($0.label).tag($0) }
        }
        .pickerStyle(.menu)
        .filterRow()
        Picker("Colour", selection: binding(\.colour)) {
            ForEach(GamesQuery.Colour.allCases) { Text($0.label).tag($0) }
        }
        .pickerStyle(.menu)
        .filterRow()
        Picker("Time control", selection: binding(\.time)) {
            ForEach(GamesQuery.Time.allCases) { Text($0.label).tag($0) }
        }
        .pickerStyle(.menu)
        .filterRow()
        Picker("Opening", selection: binding(\.opening)) {
            Text("Any opening").tag(String?.none)
            ForEach(openingChoices(q.opening), id: \.name) { f in
                Text(f.count.map { "\(f.name) (\(GamesWords.thousands($0)))" } ?? f.name)
                    .tag(String?.some(f.name))
            }
        }
        .pickerStyle(.menu)
        .filterRow()
        if let lessonName {
            Button {
                model.filter { $0.lesson = nil }
            } label: {
                HStack(spacing: 6) {
                    Text(lessonName)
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
            .accessibilityLabel("Show every opening, not only the \(lessonName)")
            .listRowBackground(Color.clear)
            .listRowInsets(EdgeInsets(top: 4, leading: 0, bottom: 4, trailing: 0))
        }
    }

    // The families named so far, with the chosen one kept while its games are still being named.
    private func openingChoices(_ chosen: String?) -> [(name: String, count: Int?)] {
        let list = model.families.map { (name: $0.name, count: Optional($0.count)) }
        guard let chosen, !list.contains(where: { $0.name == chosen }) else { return list }
        return list + [(name: chosen, count: nil)]
    }

    private func binding<T>(_ key: WritableKeyPath<GamesQuery, T>) -> Binding<T> {
        Binding(
            get: { model.query[keyPath: key] },
            set: { value in model.filter { $0[keyPath: key] = value } })
    }

    private func pager(_ page: Int, _ pages: Int) -> some View {
        HStack {
            Button("Newer") {
                model.goPage(page - 1, of: pages)
                onPage()
            }
            .disabled(page <= 1)
            Spacer(minLength: 8)
            Text("Page \(GamesWords.thousands(page)) of \(GamesWords.thousands(pages))")
                .font(.ui(15, relativeTo: .subheadline).monospacedDigit())
                .foregroundStyle(Color.ch(.mutedForeground))
            Spacer(minLength: 8)
            Button("Older") {
                model.goPage(page + 1, of: pages)
                onPage()
            }
            .disabled(page >= pages)
        }
        .buttonStyle(.secondaryAction)
        .frame(minHeight: 44)
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Pages")
        .listRowBackground(Color.clear)
        .listRowInsets(EdgeInsets(top: 6, leading: 0, bottom: 6, trailing: 0))
    }
}

extension View {
    // A filter menu row: 44pt, the app's row surface.
    fileprivate func filterRow() -> some View {
        self
            .font(.ui(16, relativeTo: .body))
            .tint(Color.ch(.primary))
            .frame(minHeight: 44)
            .warmRow()
    }
}

// One game: how it went and against whom, its opening (the Lichess name, else ours), where it
// left the line, the time control and when.
private struct GameRow: View {
    let game: GameRecord
    let verdict: GameVerdict?
    let name: String?
    @Environment(Navigator.self) private var nav

    var body: some View {
        Button {
            nav.push(.chessComGame(game.id))
        } label: {
            HStack(alignment: .top, spacing: 10) {
                VStack(alignment: .leading, spacing: 3) {
                    Text(
                        "\(Text(GameText.result(game)).font(.ui(17, relativeTo: .body, weight: .medium)).foregroundStyle(resultColor)) \(Text("against \(GameText.player(game.opponent))").foregroundStyle(Color.ch(.mutedForeground)))"
                    )
                    .font(.ui(17, relativeTo: .body))
                    .fixedSize(horizontal: false, vertical: true)
                    Text(name ?? GameText.opening(verdict))
                        .font(.ui(15, relativeTo: .subheadline))
                        .foregroundStyle(Color.ch(.mutedForeground))
                        .lineLimit(2)
                    if let exit = GameText.exit(verdict) {
                        Text(exit)
                            .font(.ui(15, relativeTo: .subheadline))
                            .foregroundStyle(
                                verdict?.leftBy == .you
                                    ? Color.ch(.foreground) : Color.ch(.faintForeground))
                    }
                }
                Spacer(minLength: 8)
                VStack(alignment: .trailing, spacing: 3) {
                    Text(GameText.timeClass(game))
                    Text(GameText.whenPlayed(game.endTime, now: Clock.shared.now))
                }
                .font(.ui(14, relativeTo: .footnote).monospacedDigit())
                .foregroundStyle(Color.ch(.mutedForeground))
                Image(systemName: "chevron.right")
                    .font(.system(size: 13, weight: .semibold))
                    .foregroundStyle(Color.ch(.faintForeground))
                    .padding(.top, 4)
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

    // The words carry the result; the colour only repeats it.
    private var resultColor: Color {
        switch game.result {
        case .win: Color.ch(.success)
        case .loss: Color.ch(.destructive)
        case .draw: Color.ch(.foreground)
        }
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
