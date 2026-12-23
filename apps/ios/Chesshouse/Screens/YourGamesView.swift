// "Your games" (the site's components/review/your-games.tsx): the learner links a Chess.com
// username, and the app reads their recent public games (Games/ChessComClient.swift), compares
// them with our lines as SAN text (Games/GameInsights.swift) and says, opening by opening, where
// they leave the line. Holes seen in at least two games become trouble spots
// (ProgressStore.addGameHoles), once each: `through` remembers the newest game already counted.
// Shown only when GamesConfig.enabled (off until Chess.com agrees in writing).
import Observation
import SwiftUI

// The latest analysis, shared by this screen and the Progress tab's summary, so moving between
// them doesn't read the games again. Every read is user-initiated: opening this screen, or
// Refresh.
@MainActor @Observable final class YourGamesModel {
    static let shared = YourGamesModel()

    enum Analysis: Equatable {
        case idle
        case loading
        case failed(String)
        case empty
        case done(GameSummary, added: Int)
    }

    private(set) var analysis: Analysis = .idle
    // Whose games `analysis` describes (lowercased).
    private(set) var player: String?
    private var run = 0
    // Bumped when a read is cancelled and nothing is left to show, so the screen's task starts
    // it again once the screen is back (it never shows "Reading your games" with nothing reading).
    private(set) var interrupted = 0

    // Every line of every opening, in content order (ties break by it).
    let book = GameInsights.book(ContentStore.shared.openings)

    // The analysis for `username`, if it's done.
    func summary(for username: String) -> GameSummary? {
        guard player == username.lowercased(), case .done(let s, _) = analysis else { return nil }
        return s
    }

    // Reads once per player unless asked again (Refresh).
    func analyseIfNeeded(_ username: String) async {
        if player == username.lowercased(), analysis != .idle { return }
        await analyse(username)
    }

    func analyse(_ username: String) async {
        run += 1
        let id = run
        // What to show again if this read is cancelled (the screen went away mid-read).
        let previous: Analysis =
            player == username.lowercased() && analysis != .loading ? analysis : .idle
        player = username.lowercased()
        analysis = .loading
        let games: [GameInput]
        do {
            games = try await ChessComClient.loadGames(username: username)
        } catch {
            guard id == run else { return }
            // Left the screen mid-read: keep what was there, or read again next time, rather
            // than show an error.
            if error is CancellationError || Task.isCancelled {
                analysis = previous
                if previous == .idle { interrupted += 1 }
                return
            }
            let message = (error as? ChessComError ?? .failed).errorDescription ?? ""
            analysis = .failed(message)
            Announce.say(message)
            return
        }
        guard id == run else { return }
        if games.isEmpty {
            analysis = .empty
            return
        }
        let verdicts = games.map { GameInsights.verdict($0, book) }
        let summary = GameInsights.summarise(verdicts, book)

        // Add the new holes, unless the learner unlinked (or switched) while this ran.
        let store = ProgressStore.shared
        var added = 0
        if let link = store.chessCom,
            link.username?.lowercased() == username.lowercased()
        {
            let newest = games.map(\.endTime).max() ?? ""
            if link.through.map({ newest > $0 }) ?? true {
                let spots = GameInsights.newHoleSpots(verdicts, book, since: link.through)
                // Count the spots that changed, not the misses: several games can add to one
                // spot, and spots only land on lines the learner has studied.
                let before = Self.marks(store.troubleSpots())
                store.addGameHoles(spots, through: newest)
                let after = Self.marks(store.troubleSpots())
                added = after.filter { before[$0.key] != $0.value }.count
            }
        }
        analysis = .done(summary, added: added)
        Announce.say(
            added > 0
                ? "Added \(StatusText.plural(added, "trouble spot", "trouble spots")) to Review."
                : "From your last \(StatusText.plural(summary.total, "standard game", "standard games"))."
        )
    }

    private static func marks(_ spots: [TroubleSpot]) -> [String: TroubleMark] {
        Dictionary(spots.map { ("\($0.key)\n\($0.ply)", $0.mark) }, uniquingKeysWith: { a, _ in a })
    }

    // Unlinking (or linking someone else) forgets the analysis.
    func forget() {
        run += 1
        player = nil
        analysis = .idle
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

    var body: some View {
        List {
            Section {
                VStack(alignment: .leading, spacing: 12) {
                    Text(
                        "Your Chess.com games, as \(Text(username).foregroundStyle(Color.ch(.foreground)))"
                    )
                    .font(.ui(16, relativeTo: .callout))
                    .foregroundStyle(Color.ch(.mutedForeground))
                    ActionRow {
                        Button("Refresh") { Task { await model.analyse(username) } }
                            .buttonStyle(.secondaryAction)
                            .disabled(model.analysis == .loading)
                            .accessibilityIdentifier("chesscom-refresh")
                        Button("Unlink") { confirming = true }
                            .buttonStyle(.secondaryAction)
                            .accessibilityIdentifier("chesscom-unlink")
                    }
                }
                .listRowBackground(Color.clear)
                .listRowInsets(EdgeInsets(top: 4, leading: 4, bottom: 4, trailing: 4))
            }
            AnalysisSections(analysis: model.analysis)
        }
        .warmList()
        .refreshable { await model.analyse(username) }
        .task(id: model.interrupted) { await model.analyseIfNeeded(username) }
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

private struct AnalysisSections: View {
    let analysis: YourGamesModel.Analysis

    var body: some View {
        Section {
            status
                .padding(.vertical, 4)
                .listRowBackground(Color.clear)
                .listRowInsets(EdgeInsets(top: 4, leading: 4, bottom: 4, trailing: 4))
        }
        if case .done(let summary, _) = analysis {
            if summary.openings.isEmpty {
                Section {
                    Text(
                        "None of these games reached an opening you can learn here, on the side you played."
                    )
                    .font(.ui(16, relativeTo: .callout))
                    .foregroundStyle(Color.ch(.mutedForeground))
                    .warmRow()
                }
            } else {
                Section {
                    ForEach(summary.openings, id: \.slug) { o in
                        OpeningInsightRow(insight: o)
                    }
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

    @ViewBuilder private var status: some View {
        switch analysis {
        case .idle, .loading:
            HStack(spacing: 10) {
                ProgressView()
                Text("Reading your games")
                    .font(.ui(16, relativeTo: .callout))
                    .foregroundStyle(Color.ch(.mutedForeground))
            }
            .frame(minHeight: 44)
            .accessibilityElement(children: .combine)
        case .failed(let message):
            Text(message)
                .font(.ui(16, relativeTo: .callout))
                .foregroundStyle(Color.ch(.destructive))
        case .empty:
            Text("No standard games found in your recent months.")
                .font(.ui(16, relativeTo: .callout))
                .foregroundStyle(Color.ch(.mutedForeground))
        case .done(let summary, let added):
            VStack(alignment: .leading, spacing: 4) {
                Text(
                    "From your last \(StatusText.plural(summary.total, "standard game", "standard games"))."
                )
                .font(.ui(16, relativeTo: .callout))
                .foregroundStyle(Color.ch(.mutedForeground))
                if added > 0 {
                    Button {
                        AppRouter.shared.showReview()
                    } label: {
                        Text(
                            "Added \(StatusText.plural(added, "trouble spot", "trouble spots")) to Review."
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
}

// One opening: the results, the most common hole with "Practise move N", and where opponents
// leave the line.
private struct OpeningInsightRow: View {
    let insight: OpeningInsight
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
            if let hole {
                Button("Practise move \(InsightText.moveNo(hole.ply))") {
                    nav.push(.practice(hole.lineKey, ply: hole.ply))
                }
                .buttonStyle(.secondaryAction)
                .accessibilityLabel(
                    "Practise move \(InsightText.moveNo(hole.ply)) of the \(o.opening)")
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
