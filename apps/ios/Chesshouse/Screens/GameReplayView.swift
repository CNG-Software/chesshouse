// One of the learner's Chess.com games on the board (the site's components/review/
// game-viewer.tsx), from "Your games". The moves are replayed by Games/GameReplay.swift, the
// app's one piece of chess-rule code, which only reads games already played and Lichess's
// evaluation lines. It opens on the position before the move where the game left our line, with
// "Practise move N" there. For the position on the board it also shows the Lichess opening name
// (Games/OpeningNames.swift), our line's move as the green G arrow, the best moves from the
// Lichess cloud (GameEvals; the top one as the Y arrow when it differs from ours), an evaluation
// bar, and a verdict on each move (Games/MoveVerdict.swift): "?!", "?" and "??" in the move list,
// the word under the move just played. Nothing plays on its own and no engine of ours runs: step
// with the buttons, the track under the board, a swipe on the board, or a move in the list.
import SwiftUI

struct GameReplayView: View {
    let id: String
    @State private var game: LoadedGame?
    @State private var evals: GameEvals?
    @State private var ply = 0
    @State private var loaded = false
    // Whether the last step should be spoken: the scrubber speaks its own value.
    @State private var speakStep = true
    @Environment(Navigator.self) private var nav
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var viewport: CGFloat = 0
    // The room kept under the board on short screens: the bar, ticks, controls and the callout.
    @ScaledMetric(relativeTo: .body) private var belowBoard: CGFloat = 300
    private let model = YourGamesModel.shared

    init(id: String) {
        self.id = id
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                if !loaded {
                    Color.clear.frame(height: 1)
                } else if let game {
                    header(game)
                    if let plies = game.plies, let evals {
                        replay(game, plies, evals)
                    } else {
                        unreadable(game)
                    }
                    links(game)
                } else if model.loading {
                    searching
                } else {
                    missing
                }
            }
            .padding(.horizontal, 16)
            .padding(.bottom, 24)
        }
        .onViewportHeight { viewport = $0 }
        .background(Color.ch(.background))
        .navigationTitle("Your game")
        .navigationBarTitleDisplayMode(.inline)
        // A focused screen, like a lesson: the tab bar would float over the move list.
        .toolbar(.hidden, for: .tabBar)
        // Read and replay the game once, when the screen first shows (SwiftUI may build this
        // view many times; the replay shouldn't run each time).
        .task {
            if let username = ProgressStore.shared.chessCom?.username {
                model.appeared(username)
            }
            guard !loaded else { return }
            var found = model.record(id)
            if found == nil, let username = ProgressStore.shared.chessCom?.username {
                found = await ChessComClient.findGame(username: username, id: id)
            }
            if let found { await open(found) }
            loaded = true
        }
        .onDisappear { model.disappeared() }
        // Not cached yet: the history load (running while this screen shows) may bring it.
        .onChange(of: model.records.count) { _, _ in
            if game == nil, let found = model.record(id) { Task { await open(found) } }
        }
        // VoiceOver hears where a step landed once the steps settle (0.3s), each announcement
        // replacing the last rather than queueing behind it; not after a scrub, which speaks
        // its own value.
        .task(id: ply) {
            guard speakStep, UIAccessibility.isVoiceOverRunning else { return }
            try? await Task.sleep(for: .milliseconds(300))
            guard !Task.isCancelled else { return }
            UIAccessibility.post(
                notification: .announcement,
                argument: NSAttributedString(
                    string: speech, attributes: [.accessibilitySpeechQueueAnnouncement: false]))
        }
        .sensoryFeedback(.selection, trigger: ply)
    }

    // The game replayed off the main actor (a long game is thousands of move generations).
    private func open(_ record: GameRecord) async {
        guard game == nil else { return }
        let g = await LoadedGame.load(record)
        guard game == nil else { return }
        game = g
        evals = g.positions.flatMap { positions in
            g.plies.map { GameEvals(plies: $0, positions: positions) }
        }
        ply = g.startPly
    }

    // MARK: - Header

    private func header(_ g: LoadedGame) -> some View {
        let r = g.record
        return VStack(alignment: .leading, spacing: 6) {
            Text("You\(r.me.rating.map { " (\($0))" } ?? "") vs \(GameText.player(r.opponent))")
                .font(.display(26, relativeTo: .title2, weight: .medium))
                .foregroundStyle(Color.ch(.foreground))
                .fixedSize(horizontal: false, vertical: true)
            Text("\(GameText.result(r)), with \(r.color == .white ? "White" : "Black").")
                .font(.ui(17, relativeTo: .body, weight: .medium))
                .foregroundStyle(Color.ch(.foreground))
            if !meta(r).isEmpty {
                Text(meta(r))
                    .font(.ui(15, relativeTo: .subheadline))
                    .foregroundStyle(Color.ch(.mutedForeground))
            }
            if let (o, l) = g.line {
                Text("\(o.name), \(l.name)")
                    .font(.ui(15, relativeTo: .subheadline))
                    .foregroundStyle(Color.ch(.mutedForeground))
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .padding(.top, 8)
        .accessibilityElement(children: .combine)
    }

    // "Blitz, 12 December 2026"; the date alone for an unknown time class, the time class
    // alone when the date won't read.
    private func meta(_ r: GameRecord) -> String {
        let when = ISODate.parse(r.endTime)?.formatted(date: .long, time: .omitted)
        let kind = r.timeClass == .other ? nil : GameText.timeClass(r)
        return [kind, when].compactMap { $0 }.joined(separator: ", ")
    }

    // The Lichess name of the position on the board (the deepest named position up to it), and
    // once the game has gone past its last named position, quieter: "Sicilian Defense. Left the
    // catalog after 7...♘f6." Two lines are kept, so stepping doesn't move the board.
    @ViewBuilder private func openingName(_ g: LoadedGame, _ plies: [ReplayPly]) -> some View {
        let here = ply > 0 ? OpeningNames.shared?.openingOf(plies: plies, upTo: ply) : nil
        FigurineText(size: 16, relativeTo: .callout) { f in
            if let deepest = g.deepest, ply > deepest.ply {
                let p = deepest.ply - 1
                return Text(
                    "\(deepest.name). Left the catalog after \(InsightText.numbered(p, plies[p].san, f))."
                )
                .foregroundStyle(Color.ch(.faintForeground))
            }
            return Text(verbatim: here?.name ?? " ").foregroundStyle(Color.ch(.mutedForeground))
        }
        .font(.ui(16, relativeTo: .callout))
        .lineLimit(2, reservesSpace: true)
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(openingSpeech(g, plies, here?.name))
        .accessibilityHidden(here == nil && !(g.deepest.map { ply > $0.ply } ?? false))
    }

    private func openingSpeech(_ g: LoadedGame, _ plies: [ReplayPly], _ here: String?) -> String {
        if let deepest = g.deepest, ply > deepest.ply {
            let p = deepest.ply - 1
            return
                "\(deepest.name). Left the catalog after \(InsightText.spokenNumbered(p, plies[p].san))."
        }
        return here ?? ""
    }

    // MARK: - Board and moves

    @ViewBuilder private func replay(_ g: LoadedGame, _ plies: [ReplayPly], _ evals: GameEvals)
        -> some View
    {
        let judgements = plies.indices.map { judge($0, g, plies, evals) }
        let best = evals.get(ply)?.lines.first
        let side = BoardSide(ply: ply, game: g)
        openingName(g, plies)
        BoardView(
            fen: evals.fens[ply], orientation: g.record.color,
            lastMove: ply > 0 ? plies[ply - 1].uci : nil, arrows: arrows(side, best)
        )
        .frame(maxWidth: LessonBoard.maxSide(viewport: viewport, below: belowBoard))
        .frame(maxWidth: .infinity)
        .simultaneousGesture(swipe(plies.count))
        // Polite loading: the opening once (again after a pause), then what's on the board.
        .task(id: evals.active) { if evals.active { await evals.sweep() } }
        // Each step asks again even after going offline (want clears it); a pause waits.
        // Once a position has stayed on screen for 0.3s, so a fast run of steps doesn't ask
        // for every position on the way.
        .task(id: "\(ply) \(evals.pausedUntil == nil)") {
            guard evals.pausedUntil == nil else { return }
            try? await Task.sleep(for: .milliseconds(300))
            guard !Task.isCancelled else { return }
            await evals.want(ply > 0 ? [ply, ply - 1] : [0])
        }
        .task(id: evals.pausedUntil) {
            guard let until = evals.pausedUntil else { return }
            try? await Task.sleep(for: .seconds(max(0, until.timeIntervalSinceNow) + 0.05))
            if !Task.isCancelled { evals.resume() }
        }
        EvalBar(best: best, orientation: g.record.color)

        GameScrubber(total: plies.count, upTo: ply, exit: g.verdict.leftPly) {
            jump($0, plies.count, spoken: false)
        }
        .padding(.horizontal, 4)
        controls(plies.count)
        callout(g, plies, judgements)
        BestMovesPanel(
            ply: ply,
            ours: side.oursSan.map { ($0, side.myTurn, side.myTurn ? side.explanation : nil) },
            shown: evals.shown(ply),
            status: evals.status(ply), ended: ply == plies.count ? Self.endedText(g.record) : nil)
        LessonCard {
            GameMoveList(
                plies: plies, upTo: ply, side: g.record.color, inBook: g.bookLength,
                judgements: judgements
            ) { jump($0, plies.count) }
        }
    }

    // Our line's move from here as "our idea" (G) on the learner's turn; Lichess's top move as
    // the hint (Y) when it differs.
    private func arrows(_ side: BoardSide, _ best: EvalLine?) -> [Arrow] {
        var out: [Arrow] = []
        // G is drawn only on the learner's turn, and Y is left out only when it would sit on it.
        let drawn = side.myTurn ? side.oursUci : nil
        if let drawn { out.append(Arrow(uci: drawn, color: .G)) }
        if let top = best?.ucis.first, top != drawn {
            out.append(Arrow(uci: top, color: .Y))
        }
        return out
    }

    // What the game is doing at `ply`: our line's move from here, while still on it.
    private struct BoardSide {
        let oursUci: String?
        let oursSan: String?
        let explanation: String?  // the lesson's comment on our move (learner moves have one)
        let myTurn: Bool

        init(ply: Int, game g: LoadedGame) {
            myTurn = (ply % 2 == 0) == (g.record.color == .white)
            if let (_, line) = g.line, ply <= g.bookLength, ply < line.steps.count {
                oursUci = line.steps[ply].uci
                oursSan = line.steps[ply].san
                explanation = line.steps[ply].comment
            } else {
                oursUci = nil
                oursSan = nil
                explanation = nil
            }
        }
    }

    // What the panel says at the end of a game that ended on the board.
    static func endedText(_ r: GameRecord) -> String? {
        switch r.how {
        case .checkmate: "Checkmate. The game is over."
        case .stalemate: "Stalemate. The game is drawn."
        default: nil
        }
    }

    // The judgement on ply i (0-based): book when it's in our line or the position after it is
    // named in the catalog; otherwise from the evaluations before and after it, or nil while
    // they aren't known (the web's judge).
    private func judge(_ i: Int, _ g: LoadedGame, _ plies: [ReplayPly], _ evals: GameEvals)
        -> Judgement?
    {
        let p = plies[i]
        let mover: Side = i % 2 == 0 ? .white : .black
        if i < g.bookLength || OpeningNames.shared?.name(p.epd) != nil {
            return Judgement(verdict: .book)
        }
        guard let before = evals.get(i) else { return nil }
        let after = evals.get(i + 1)
        guard
            let w = MoveVerdicts.verdict(
                before: before, after: after, playedUci: p.uci, mover: mover, book: false)
        else { return nil }
        guard w == .mistake || w == .blunder else { return Judgement(verdict: w) }
        guard let top = before.lines.first,
            let played = before.lines.first(where: { $0.ucis.first == p.uci })
                ?? after?.lines.first,
            let san = evals.shown(i)?.sans.first?.first
        else { return Judgement(verdict: w) }
        return Judgement(
            verdict: w,
            better: .init(
                san: san, best: top, played: played))
    }

    // At the exit (and the move after it): what was played and what the line plays, with the
    // verdict on the move just played. Elsewhere: the move on the board, its verdict, and a way
    // back to the exit.
    @ViewBuilder private func callout(
        _ g: LoadedGame, _ plies: [ReplayPly], _ judgements: [Judgement?]
    ) -> some View {
        let v = g.verdict
        let just = ply > 0 ? judgements[ply - 1] : nil
        let justMine = ply > 0 && ((ply - 1) % 2 == 0) == (g.record.color == .white)
        VStack(alignment: .leading, spacing: 12) {
            if let exit = v.leftPly, let played = v.played, let expected = v.expected,
                ply == exit || ply == exit + 1
            {
                if v.leftBy == .you {
                    FigurineText(size: 20, relativeTo: .body) { f in
                        let ours = InsightText.numbered(exit, expected, f)
                            .foregroundStyle(Color.ch(.primary))
                        return Text(
                            "Here you played \(InsightText.numbered(exit, played, f)). The line plays \(ours)."
                        )
                    }
                    .prose(20)
                    .foregroundStyle(Color.ch(.foreground))
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityElement(children: .ignore)
                    .accessibilityLabel(
                        "Here you played \(InsightText.spokenNumbered(exit, played)). The line plays \(InsightText.spokenNumbered(exit, expected))."
                    )
                } else {
                    FigurineText(size: 20, relativeTo: .body) { f in
                        Text(
                            "Your opponent left the book here with \(InsightText.numbered(exit, played, f))."
                        )
                    }
                    .prose(20)
                    .foregroundStyle(Color.ch(.mutedForeground))
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityElement(children: .ignore)
                    .accessibilityLabel(
                        "Your opponent left the book here with \(InsightText.spokenNumbered(exit, played))."
                    )
                }
                if ply == exit + 1 {
                    JustPlayed(
                        judgement: just, ply: ply - 1, san: plies[ply - 1].san, mine: justMine)
                }
                if v.leftBy == .you, let key = v.lineKey {
                    Button("Practise move \(InsightText.moveNo(exit))") {
                        nav.push(.practice(key, ply: exit))
                    }
                    .buttonStyle(.secondaryAction)
                }
            } else {
                if ply > 0 {
                    let glyph = just.flatMap { Self.glyph($0.verdict) } ?? ""
                    HStack(alignment: .firstTextBaseline, spacing: 2) {
                        Text(Figurine.number(index: ply - 1))
                            .foregroundStyle(Color.ch(.mutedForeground))
                        Move(san: plies[ply - 1].san, size: 17, relativeTo: .body)
                            .foregroundStyle(justMine ? Color.ch(.primary) : Color.ch(.foreground))
                        if !glyph.isEmpty { Text(glyph).accessibilityHidden(true) }
                    }
                    .font(.prose(17, relativeTo: .body))
                    JustPlayed(
                        judgement: just, ply: ply - 1, san: plies[ply - 1].san, mine: justMine)
                } else {
                    Text("The starting position.")
                        .font(.ui(16, relativeTo: .callout))
                        .foregroundStyle(Color.ch(.mutedForeground))
                }
                if let exit = v.leftPly {
                    Button {
                        jump(exit, Int.max)
                    } label: {
                        Text("Go to where the game left the line")
                            .font(.ui(16, relativeTo: .callout, weight: .medium))
                            .foregroundStyle(Color.ch(.primary))
                            .multilineTextAlignment(.leading)
                            .frame(minHeight: 44, alignment: .leading)
                            .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .animation(reduceMotion ? nil : .easeOut(duration: 0.2), value: ply)
    }

    static func glyph(_ v: MoveVerdict) -> String? {
        switch v {
        case .inaccuracy: "?!"
        case .mistake: "?"
        case .blunder: "??"
        default: nil
        }
    }

    static func word(_ v: MoveVerdict) -> String {
        switch v {
        case .book: "Book"
        case .best: "Best"
        case .good: "Good"
        case .inaccuracy: "Inaccuracy"
        case .mistake: "Mistake"
        case .blunder: "Blunder"
        }
    }

    // MARK: - Controls

    private func controls(_ total: Int) -> some View {
        HStack(spacing: 12) {
            control("backward.end.fill", "Start", disabled: ply == 0) { jump(0, total) }
            control("chevron.left", "Previous move", disabled: ply == 0) { jump(ply - 1, total) }
            Button {
                jump(ply + 1, total)
            } label: {
                Image(systemName: "chevron.right")
                    .font(.system(size: 18, weight: .semibold))
                    .foregroundStyle(Color.ch(.primaryForeground))
                    .frame(width: 30, height: 30)
            }
            .buttonStyle(.glassProminent)
            .buttonBorderShape(.circle)
            .controlSize(.large)
            .disabled(ply == total)
            .accessibilityLabel("Next move")
            control("forward.end.fill", "End", disabled: ply == total) { jump(total, total) }
        }
        .frame(maxWidth: .infinity)
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Step through the game")
    }

    private func control(
        _ icon: String, _ label: String, disabled: Bool, action: @escaping () -> Void
    ) -> some View {
        Button(action: action) {
            Image(systemName: icon)
                .font(.system(size: 16, weight: .semibold))
                .frame(width: 30, height: 30)
        }
        .buttonStyle(.glass)
        .buttonBorderShape(.circle)
        .controlSize(.large)
        .disabled(disabled)
        .accessibilityLabel(label)
    }

    private func jump(_ p: Int, _ total: Int, spoken: Bool = true) {
        let limit = min(total, game?.plies?.count ?? 0)
        let next = max(0, min(limit, p))
        speakStep = spoken
        withAnimation(reduceMotion ? nil : .easeOut(duration: 0.2)) { ply = next }
    }

    // A mostly horizontal swipe of at least 40pt: left for the next move, right for the
    // previous one (LearnView's). Vertical drags are left to the scroll view.
    private func swipe(_ total: Int) -> some Gesture {
        DragGesture(minimumDistance: 20).onEnded { v in
            let dx = v.translation.width
            guard abs(dx) >= 40, abs(dx) > abs(v.translation.height) * 1.5 else { return }
            jump(dx < 0 ? ply + 1 : ply - 1, total)
        }
    }

    // What VoiceOver says on each step: the move and its verdict, and the callout at the exit.
    private var speech: String {
        guard let game, let plies = game.plies, let evals else { return "" }
        guard ply > 0 else { return "The starting position." }
        let p = plies[ply - 1]
        let mine = (ply % 2 == 1) == (game.record.color == .white)
        var out = "\(mine ? "You" : "Your opponent"), \(Figurine.number(index: ply - 1))\(p.san)."
        if let j = judge(ply - 1, game, plies, evals) { out += " \(Self.word(j.verdict))." }
        let v = game.verdict
        if let exit = v.leftPly, exit == ply, let played = v.played, let expected = v.expected {
            out +=
                v.leftBy == .you
                ? " Next, you played \(played); the line plays \(expected)."
                : " Next, your opponent left the book with \(played)."
        }
        return out
    }

    // MARK: - Other states

    private func unreadable(_ g: LoadedGame) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("This game's moves couldn't be read.")
                .font(.ui(16, relativeTo: .callout))
                .foregroundStyle(Color.ch(.mutedForeground))
            LessonCard {
                MoveLine(sans: g.record.sans, size: 17, relativeTo: .body)
                    .font(.prose(17, relativeTo: .body))
                    .foregroundStyle(Color.ch(.foreground))
                    .fixedSize(horizontal: false, vertical: true)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
    }

    // Still reading the history, which may bring the game.
    private var searching: some View {
        HStack(spacing: 10) {
            ProgressView()
            Text("Reading your games…")
                .font(.ui(16, relativeTo: .callout))
                .foregroundStyle(Color.ch(.mutedForeground))
        }
        .frame(minHeight: 44)
        .padding(.top, 24)
        .accessibilityElement(children: .combine)
    }

    private var missing: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("This game isn't among your Chess.com games any more.")
                .font(.display(24, relativeTo: .title2, weight: .medium))
                .foregroundStyle(Color.ch(.foreground))
                .fixedSize(horizontal: false, vertical: true)
            Button("Back to your games") { nav.pop() }
                .buttonStyle(.secondaryAction)
        }
        .padding(.top, 24)
    }

    // Only a real Chess.com address opens: https on chess.com itself.
    private static func chessComURL(_ s: String) -> URL? {
        guard let url = URL(string: s), url.scheme == "https",
            let host = url.host?.lowercased(), host == "chess.com" || host == "www.chess.com"
        else { return nil }
        return url
    }

    private func links(_ g: LoadedGame) -> some View {
        ActionRow {
            Button("Back to your games") { nav.pop() }
                .buttonStyle(.secondaryAction)
            if let url = Self.chessComURL(g.record.url) {
                Link(destination: url) {
                    Text("Open on Chess.com")
                        .font(.ui(16, relativeTo: .body, weight: .medium))
                        .foregroundStyle(Color.ch(.primary))
                        .frame(minHeight: 44)
                        .contentShape(Rectangle())
                }
                .accessibilityHint("Opens the game in the browser")
            }
        }
    }
}

// MARK: - The game, ready to show

private struct LoadedGame {
    let record: GameRecord
    let plies: [ReplayPly]?  // nil: a move couldn't be read
    let positions: GamePositions?  // the same positions, for evaluation lines
    let verdict: GameVerdict
    let line: (Opening, Line)?  // the line it followed, when it reached one of ours
    let bookLength: Int  // plies played along that line
    let startPly: Int  // the position before the exit move, else the start
    let deepest: (name: String, ply: Int)?  // the game's deepest named position

    // The verdict and our line on the main actor (cheap, and ContentStore lives there); the
    // replay and naming of the whole game off it.
    @MainActor static func load(_ record: GameRecord) async -> LoadedGame {
        let model = YourGamesModel.shared
        let verdict = model.verdict(record.id) ?? GameInsights.verdict(record.input, model.book)
        let line = verdict.lineKey.flatMap { ContentStore.shared.line(forKey: $0) }
        let sans = record.sans
        let (kept, deepest) = await Task.detached(priority: .userInitiated) {
            let kept = GameReplay.replayKeepingPositions(sans)
            return (kept, kept.flatMap { OpeningNames.shared?.openingOf(plies: $0.plies) })
        }.value
        let book =
            verdict.leftPly ?? line.map { min($0.1.steps.count, record.sans.count) } ?? 0
        return LoadedGame(
            record: record, plies: kept?.plies, positions: kept?.positions, verdict: verdict,
            line: line, bookLength: book,
            startPly: min(verdict.leftPly ?? 0, kept?.plies.count ?? 0), deepest: deepest)
    }
}

// What a move was worth, and for a mistake or blunder what was better (both evaluations from
// White's point of view, like every other number on the screen, as the web shows them).
private struct Judgement {
    let verdict: MoveVerdict
    var better: Better? = nil
    struct Better {
        let san: String
        let best: EvalLine  // the top line, and the played move's, both shown from White's view
        let played: EvalLine
    }
}

// MARK: - Parts

// The verdict on the move just played (0-based `ply`), and for a mistake or blunder what was
// better: "You played 9...♕b6?. Better was 9...♘f6 (+0.2 instead of −1.1)." The opponent's
// moves are judged too, more quietly.
private struct JustPlayed: View {
    let judgement: Judgement?
    let ply: Int
    let san: String
    let mine: Bool

    var body: some View {
        if let j = judgement {
            let bad = j.verdict == .mistake || j.verdict == .blunder
            let glyph = GameReplayView.glyph(j.verdict) ?? ""
            VStack(alignment: .leading, spacing: 4) {
                Text(
                    mine
                        ? GameReplayView.word(j.verdict)
                        : "Your opponent's move: \(GameReplayView.word(j.verdict).lowercased())"
                )
                .font(.ui(15, relativeTo: .subheadline, weight: .medium))
                .foregroundStyle(
                    !mine
                        ? Color.ch(.faintForeground)
                        : bad ? Color.ch(.destructive) : Color.ch(.mutedForeground))
                if let b = j.better {
                    FigurineText(size: 18, relativeTo: .body) { f in
                        var better = InsightText.numbered(ply, b.san, f)
                        if mine { better = better.foregroundStyle(Color.ch(.primary)) }
                        return Text(
                            "\(mine ? "You" : "Your opponent") played \(InsightText.numbered(ply, san + glyph, f)). Better was \(better) (\(MoveVerdicts.evalText(b.best)) instead of \(MoveVerdicts.evalText(b.played)))."
                        )
                    }
                    .prose(18)
                    .foregroundStyle(mine ? Color.ch(.foreground) : Color.ch(.mutedForeground))
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityElement(children: .ignore)
                    .accessibilityLabel(
                        "\(mine ? "You" : "Your opponent") played \(InsightText.spokenNumbered(ply, san)), \(GameReplayView.word(j.verdict).lowercased()). Better was \(InsightText.spokenNumbered(ply, b.san)) (\(spoken(b.best)) instead of \(spoken(b.played)))."
                    )
                }
            }
            .transition(.opacity)
        }
    }

    // A mate in words ("Black mates in 2"), not "#−2"; a number with its minus spoken.
    private func spoken(_ line: EvalLine) -> String {
        if line.mate != nil { return MoveVerdicts.words(line) }
        return MoveVerdicts.evalText(line).replacingOccurrences(of: "\u{2212}", with: "minus ")
    }
}

// The best moves for the position on the board: our line's move while the game is still on it
// ("Chesshouse plays ♘f3"), then Lichess's top moves as figurine lines with their evaluations.
// It keeps the height of three lines whatever it holds, so nothing moves as evaluations arrive,
// and never shows a spinner: a quiet sentence says what's happening instead.
private struct BestMovesPanel: View {
    let ply: Int  // 0-based ply of the move to play from here
    let ours: (san: String, mine: Bool, explanation: String?)?
    let shown: GameEvals.Shown?
    let status: GameEvals.Status
    let ended: String?

    static let lineMoves = 6
    @ScaledMetric(relativeTo: .body) private var linesHeight: CGFloat = 88
    @ScaledMetric(relativeTo: .body) private var explanationHeight: CGFloat = 58

    var body: some View {
        LessonCard {
            VStack(alignment: .leading, spacing: 10) {
                Text("Best moves for \(ply % 2 == 0 ? "White" : "Black")")
                    .font(.ui(15, relativeTo: .subheadline))
                    .foregroundStyle(Color.ch(.mutedForeground))
                    .accessibilityAddTraits(.isHeader)
                if let ours {
                    FigurineText(size: 20, relativeTo: .body) { f in
                        let move = InsightText.numbered(ply, ours.san, f)
                            .foregroundStyle(Color.ch(.primary))
                        return Text(
                            "\(ours.mine ? "Chesshouse plays" : "The line goes on with") \(move)")
                    }
                    .prose(20)
                    .foregroundStyle(Color.ch(.foreground))
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityElement(children: .ignore)
                    .accessibilityLabel(
                        "\(ours.mine ? "Chesshouse plays" : "The line goes on with") \(InsightText.spokenNumbered(ply, ours.san))"
                    )
                    // The lesson's explanation of our move, on the learner's turn. At least two
                    // lines are kept so a short one doesn't pull the lines below up and down.
                    if ours.mine, let explanation = ours.explanation, !explanation.isEmpty {
                        Text(explanation)
                            .prose(18)
                            .foregroundStyle(Color.ch(.foreground))
                            .fixedSize(horizontal: false, vertical: true)
                            .frame(
                                maxWidth: .infinity, minHeight: explanationHeight,
                                alignment: .topLeading
                            )
                            .id(explanation)
                            .transition(.opacity)
                    }
                }
                VStack(alignment: .leading, spacing: 4) {
                    if let ended {
                        quiet(ended)
                    } else if status == .ready, let shown {
                        ForEach(Array(shown.eval.lines.enumerated()), id: \.offset) { i, l in
                            lineRow(i, l, Array(shown.sans[i].prefix(Self.lineMoves)))
                        }
                    } else {
                        quiet(Self.statusText(status))
                    }
                }
                .frame(maxWidth: .infinity, minHeight: linesHeight, alignment: .topLeading)
                .accessibilityElement(children: .contain)
                .accessibilityLabel("Lichess's top moves")
                Text("Evaluations from the Lichess cloud")
                    .font(.ui(13, relativeTo: .caption))
                    .foregroundStyle(Color.ch(.faintForeground))
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    private func lineRow(_ i: Int, _ l: EvalLine, _ sans: [String]) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 12) {
            Text(MoveVerdicts.evalText(l))
                .font(.ui(14, relativeTo: .footnote).monospacedDigit())
                .foregroundStyle(Color.ch(.mutedForeground))
                .frame(minWidth: 44, alignment: .leading)
            FigurineText(size: 16, relativeTo: .callout) { f in Self.fromPly(ply, sans, f) }
                .font(.prose(16, relativeTo: .callout))
                .foregroundStyle(i == 0 ? Color.ch(.foreground) : Color.ch(.mutedForeground))
                .lineLimit(1)
                .truncationMode(.tail)
        }
        .frame(minHeight: 28)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(MoveVerdicts.words(l)): \(Self.spokenFromPly(ply, sans))")
    }

    private func quiet(_ text: String) -> some View {
        Text(text)
            .font(.ui(15, relativeTo: .subheadline))
            .foregroundStyle(Color.ch(.mutedForeground))
            .fixedSize(horizontal: false, vertical: true)
    }

    static func statusText(_ s: GameEvals.Status) -> String {
        switch s {
        case .loading: "Looking up this position…"
        case .noEval, .ready: "No evaluation for this position yet."
        case .paused: "Evaluations paused for a minute."
        case .offline: "You're offline, so there are no evaluations."
        case .failed: "Couldn't get an evaluation for this position."
        }
    }

    // "9...♘f6 10.♗e2 ♗e7": a line numbered from `ply` (0-based).
    static func fromPly(_ ply: Int, _ sans: [String], _ f: Figurine) -> Text {
        var text = Text(verbatim: "")
        for (k, san) in sans.enumerated() {
            let p = ply + k
            let no = p % 2 == 0 ? "\(p / 2 + 1)." : k == 0 ? "\(p / 2 + 1)..." : ""
            text = Text("\(text)\(Text(verbatim: (k > 0 ? " " : "") + no))\(f.move(san))")
        }
        return text
    }

    static func spokenFromPly(_ ply: Int, _ sans: [String]) -> String {
        sans.enumerated().map { k, san in
            let p = ply + k
            let no = p % 2 == 0 ? "\(p / 2 + 1). " : k == 0 ? "\(p / 2 + 1)... " : ""
            return no + san
        }.joined(separator: " ")
    }
}

// White's winning chance from the best line, as a slim flat bar under the board in the board's
// own square colours (White's share light, Black's dark; no gradient), White's share growing from
// White's side. It keeps its space when there's no evaluation (hidden, not removed), so nothing
// moves as evaluations arrive. VoiceOver reads it in words ("White is better, +0.8").
private struct EvalBar: View {
    let best: EvalLine?
    let orientation: Side
    @AppStorage("board") private var board = GeneratedTheme.defaultBoard
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        let theme = Boards.theme(board)
        let chance = best.map { MoveVerdicts.winChance($0, .white) } ?? 0.5
        HStack(spacing: 8) {
            GeometryReader { geo in
                ZStack(alignment: .leading) {
                    Capsule().fill(theme.squareDark.color)
                    Rectangle().fill(theme.squareLight.color)
                        .frame(width: geo.size.width * chance)
                }
                .clipShape(Capsule())
                .overlay(Capsule().stroke(Color.ch(.border), lineWidth: 1))
                .scaleEffect(x: orientation == .white ? 1 : -1)
            }
            .frame(height: 6)
            .animation(reduceMotion ? nil : .easeOut(duration: 0.5), value: chance)
            Text(best.map(MoveVerdicts.evalText) ?? "")
                .font(.ui(13, relativeTo: .caption).monospacedDigit())
                .foregroundStyle(Color.ch(.mutedForeground))
                .frame(minWidth: 40, alignment: .trailing)
        }
        .opacity(best == nil ? 0 : 1)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Evaluation")
        .accessibilityValue(best.map(MoveVerdicts.words) ?? "")
        .accessibilityHidden(best == nil)
    }
}

// Progress through the game as a track (a game is too long for one tick per move): filled up to
// the current move, with a mark where it left the line. Tap or drag sideways to scrub;
// VoiceOver adjusts it a move at a time.
private struct GameScrubber: View {
    let total: Int
    let upTo: Int
    let exit: Int?
    let onScrub: (Int) -> Void
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var width: CGFloat = 0
    @State private var scrubbing: Bool?

    private static let reach: CGFloat = 18  // 8pt track + 2 × 18 = 44pt to touch

    var body: some View {
        let fraction = total > 0 ? CGFloat(upTo) / CGFloat(total) : 0
        ZStack(alignment: .leading) {
            Capsule().fill(Color.ch(.secondary))
                .overlay(Capsule().stroke(Color.ch(.border), lineWidth: 1))
            Capsule().fill(Color.ch(.primary))
                .frame(width: max(0, width * fraction))
            if let exit, total > 0 {
                Rectangle().fill(Color.ch(.foreground))
                    .frame(width: 2, height: 14)
                    .offset(x: width * CGFloat(exit) / CGFloat(total) - 1)
            }
        }
        .frame(height: 8)
        .animation(reduceMotion ? nil : .easeOut(duration: 0.2), value: upTo)
        .onGeometryChange(for: CGFloat.self) {
            $0.size.width
        } action: {
            width = $0
        }
        .padding(.vertical, Self.reach)
        .contentShape(Rectangle())
        .onTapGesture { loc in onScrub(ply(at: loc.x)) }
        .simultaneousGesture(
            DragGesture(minimumDistance: 4)
                .onChanged { v in
                    if scrubbing == nil {
                        scrubbing = abs(v.translation.width) > abs(v.translation.height)
                    }
                    guard scrubbing == true else { return }
                    let p = ply(at: v.location.x)
                    if p != upTo { onScrub(p) }
                }
                .onEnded { _ in scrubbing = nil }
        )
        .padding(.vertical, -Self.reach)
        .accessibilityElement()
        .accessibilityLabel("Moves")
        .accessibilityValue(
            upTo == 0
                ? "The starting position"
                : "Move \((upTo - 1) / 2 + 1), \((upTo - 1) % 2 == 0 ? "White" : "Black")"
        )
        .accessibilityAdjustableAction { direction in
            switch direction {
            case .increment: if upTo < total { onScrub(upTo + 1) }
            case .decrement: if upTo > 0 { onScrub(upTo - 1) }
            @unknown default: break
            }
        }
    }

    private func ply(at x: CGFloat) -> Int {
        guard width > 0 else { return upTo }
        return max(0, min(total, Int((x / width * CGFloat(total)).rounded())))
    }
}

// The moves in numbered pairs, each a button to that position. The current move is marked; the
// learner's own moves along our line are primary ("in book"), moves still to come faint. A move
// judged an inaccuracy, mistake or blunder carries "?!", "?" or "??" (the opponent's quieter),
// with the word for VoiceOver.
private struct GameMoveList: View {
    let plies: [ReplayPly]
    let upTo: Int
    let side: Side
    let inBook: Int
    let judgements: [Judgement?]
    let onJump: (Int) -> Void
    // Room for "100." at the text size in use.
    @ScaledMetric(relativeTo: .subheadline) private var numberWidth: CGFloat = 34

    var body: some View {
        let rows = stride(from: 0, to: plies.count, by: 2).map { $0 }
        LazyVGrid(
            columns: [
                GridItem(.fixed(numberWidth), spacing: 6, alignment: .trailing),
                GridItem(.flexible(), spacing: 6), GridItem(.flexible(), spacing: 6),
            ],
            alignment: .leading, spacing: 2
        ) {
            ForEach(rows, id: \.self) { i in
                Text("\(i / 2 + 1).")
                    .font(.ui(14, relativeTo: .subheadline).monospacedDigit())
                    .foregroundStyle(Color.ch(.mutedForeground))
                    .accessibilityHidden(true)
                cell(i)
                if i + 1 < plies.count { cell(i + 1) } else { Color.clear.frame(height: 1) }
            }
        }
    }

    private func cell(_ i: Int) -> some View {
        let n = i + 1  // the position after this move
        let played = n <= upTo
        let current = n == upTo
        let mine = (i % 2 == 0) == (side == .white)
        let verdict = judgements.indices.contains(i) ? judgements[i]?.verdict : nil
        let glyph = verdict.flatMap(GameReplayView.glyph)
        let color: Color =
            !played
            ? Color.ch(.faintForeground)
            : mine && i < inBook ? Color.ch(.primary) : Color.ch(.foreground)
        return Button {
            onJump(n)
        } label: {
            HStack(alignment: .firstTextBaseline, spacing: 1) {
                Move(san: plies[i].san, size: 17, relativeTo: .body)
                    .foregroundStyle(color)
                if let glyph {
                    Text(glyph)
                        .foregroundStyle(
                            mine ? Color.ch(.foreground) : Color.ch(.faintForeground))
                }
            }
            .font(.prose(17, relativeTo: .body))
            .padding(.horizontal, 8)
            .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
            .background(
                current ? Color.ch(.secondary) : Color.clear,
                in: RoundedRectangle(cornerRadius: 6)
            )
            .overlay {
                if current {
                    RoundedRectangle(cornerRadius: 6)
                        .stroke(Color.ch(.primary).opacity(0.6), lineWidth: 1)
                }
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(
            "\(Figurine.number(index: i))\(plies[i].san)\(i < inBook ? ", in book" : "")\(glyph != nil ? ", \(verdict.map(GameReplayView.word)?.lowercased() ?? "")" : "")"
        )
        .accessibilityAddTraits(current ? .isSelected : [])
    }
}
