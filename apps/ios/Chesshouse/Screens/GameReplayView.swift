// One of the learner's Chess.com games on the board (the site's components/games/
// game-viewer.tsx), from "Your games". The moves are replayed by Games/GameReplay.swift, the
// app's one piece of chess-rule code, which only reads games already played and Lichess's
// evaluation lines. It opens on the position before the move where the game left our line, with
// "Practise move N" there. For the position on the board it also shows the Lichess opening name
// (Games/OpeningNames.swift), our line's move as the green G arrow, the best moves from the
// Lichess cloud (GameEvals; the top one as the Y arrow when it differs from ours), an evaluation
// bar, and a verdict on each move (Games/MoveVerdict.swift): "?!", "?" and "??" in the move list,
// the word under the move just played (GamePositionNote).
//
// The evaluation graph under the board (EvalGraph) is also the scrubber. "Previous mistake" and
// "Next mistake" go to the position BEFORE each of the learner's slips and keep the answer back
// (best moves, arrows, our line's move) until "Show the best move" or the next step. Lichess
// covers only about the first 8-10 moves, so the screen says where its evaluations stop
// (OpeningReview) and never that the rest was clean. "Newer game" and "Older game" follow the
// list's filters in place of this screen, so Back still returns to the list.
//
// Nothing plays on its own and no engine of ours runs: step with the buttons, the graph, a swipe
// on the board, or a move in the list.
import SwiftUI

struct GameReplayView: View {
    let id: String
    @State private var game: LoadedGame?
    @State private var evals: GameEvals?
    @State private var ply = 0
    @State private var loaded = false
    // The position a mistake button asked about, and whether its answer has been shown; nil once
    // the learner moves on.
    @State private var asked: (at: Int, shown: Bool)?
    // Whether the last step should be spoken: not before the learner has taken one (opening a game
    // must not cut off "Lost on time against …", or the title), and the graph speaks its own value.
    @State private var speakStep = false
    @Environment(Navigator.self) private var nav
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var viewport: CGFloat = 0
    // The room kept under the board on short screens: the bar, the graph and the controls.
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
        .toolbar {
            ToolbarItemGroup(placement: .topBarTrailing) { GameNeighbours(id: id, nav: nav) }
        }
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
        .task(id: "\(ply) \(asked != nil)") {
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

    // "Lost on time against opp (1250)", then "Blitz, 23 December 2026, with Black (1204). Lesson:
    // Caro-Kann Defense, Classical Variation."
    private func header(_ g: LoadedGame) -> some View {
        let r = g.record
        return VStack(alignment: .leading, spacing: 4) {
            Text("\(GameText.result(r)) against \(GameText.player(r.opponent))")
                .font(.display(24, relativeTo: .title2, weight: .medium))
                .foregroundStyle(Color.ch(.foreground))
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityAddTraits(.isHeader)
            Text(details(g))
                .font(.ui(15, relativeTo: .subheadline))
                .foregroundStyle(Color.ch(.mutedForeground))
                .fixedSize(horizontal: false, vertical: true)
        }
        .padding(.top, 4)
    }

    // The date alone for an unknown time class, the time class alone when the date won't read.
    private func details(_ g: LoadedGame) -> String {
        let r = g.record
        let when = ISODate.parse(r.endTime)?.formatted(date: .long, time: .omitted)
        let kind = r.timeClass == .other ? nil : GameText.timeClass(r)
        let side = "\(r.color == .white ? "White" : "Black")\(r.me.rating.map { " (\($0))" } ?? "")"
        let played = [kind, when, "with \(side)"].compactMap { $0 }.joined(separator: ", ")
        // Without a kind or a date the sentence would start "with White".
        let first = played.prefix(1).uppercased() + played.dropFirst()
        return g.line.map { "\(first). Lesson: \($0.0.name), \($0.1.name)." } ?? "\(first)."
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
        let slips = plies.indices.filter {
            ($0 % 2 == 0) == (g.record.color == .white)
                && judgements[$0]?.verdict.isSlip == true
        }
        let asking = asked.flatMap { a in
            a.at == ply && !a.shown && slips.contains(ply) ? judgements[ply]?.verdict : nil
        }
        BoardView(
            fen: evals.fens[ply], orientation: g.record.color,
            lastMove: ply > 0 ? plies[ply - 1].uci : nil,
            arrows: asking == nil ? arrows(side, best) : []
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

        EvalGraph(
            best: evals.fens.indices.map { evals.get($0)?.lines.first }, position: ply,
            exit: g.verdict.leftPly,
            slips: slips.compactMap { i in
                judgements[i].map { EvalGraph.Slip(at: i + 1, kind: $0.verdict) }
            }
        ) { jump($0, plies.count, spoken: false) }
        VStack(spacing: 10) {
            controls(plies.count)
            mistakes(slips)
            GraphKey(exit: g.verdict.leftPly != nil)
            // Room for two lines from the start: the sentence comes once the lookups end, below
            // the buttons, so they never move under a finger.
            let known = reach(g, plies, evals, judgements)
            Text(known ?? " ")
                .font(.ui(13, relativeTo: .caption))
                .foregroundStyle(Color.ch(.mutedForeground))
                .lineLimit(2...6)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .topLeading)
                .accessibilityHidden(known == nil)
                .accessibilityIdentifier("eval-reach")
        }
        openingName(g, plies)
        GamePositionNote(
            ply: ply, plies: plies, side: g.record.color, verdict: g.verdict,
            just: ply > 0 ? judgements[ply - 1] : nil, asking: asking
        ) { if let exit = g.verdict.leftPly { jump(exit, plies.count) } }
        .animation(reduceMotion ? nil : .easeOut(duration: 0.2), value: ply)
        BestMovesPanel(
            ply: ply, matched: g.line != nil,
            ours: side.oursSan.map { ($0, side.myTurn, side.myTurn ? side.explanation : nil) },
            shown: evals.shown(ply),
            status: evals.status(ply), ended: ply == plies.count ? Self.endedText(g.record) : nil,
            hidden: asking != nil
        ) { showAnswer(evals) }
        LessonCard {
            VStack(alignment: .leading, spacing: 8) {
                GameMoveList(
                    plies: plies, upTo: ply, side: g.record.color, inBook: g.bookLength,
                    judgements: judgements
                ) { jump($0, plies.count) }
                if g.bookLength > 0 {
                    Text("Your moves in colour followed the line.")
                        .font(.ui(13, relativeTo: .caption))
                        .foregroundStyle(Color.ch(.mutedForeground))
                        .padding(.leading, 8)
                }
            }
        }
    }

    // "Lichess has no evaluations after move 9. No mistakes found up to move 9.", or what the
    // look-ups are waiting for until that is known (the mistake buttons may be off meanwhile).
    private func reach(
        _ g: LoadedGame, _ plies: [ReplayPly], _ evals: GameEvals, _ judgements: [Judgement?]
    ) -> String? {
        let known = OpeningReview.coverage(
            total: plies.count, swept: GameEvals.sweepPlies + 1,
            over: Self.endedText(g.record) != nil, waiting: evals.waiting, answer: evals.answer)
        let clean =
            known.settled
            ? OpeningReview.cleanNote(
                verdicts: judgements.map { $0?.verdict }, side: g.record.color,
                answer: evals.answer,
                listed: { i in
                    evals.get(i)?.lines.contains { $0.ucis.first == plies[i].uci } ?? false
                }) : nil
        let parts = [known.note, clean].compactMap { $0 }
        return parts.isEmpty ? nil : parts.joined(separator: " ")
    }

    // To the position before each of the learner's inaccuracies, mistakes and blunders, with the
    // answer kept back.
    private func mistakes(_ slips: [Int]) -> some View {
        let earlier = OpeningReview.previous(slips, from: ply)
        let later = OpeningReview.next(slips, from: ply, asked: asked?.at == ply)
        return ViewThatFits(in: .horizontal) {
            HStack(spacing: 10) { mistakeButtons(earlier, later) }
            VStack(spacing: 10) { mistakeButtons(earlier, later) }
        }
    }

    @ViewBuilder private func mistakeButtons(_ earlier: Int?, _ later: Int?) -> some View {
        mistakeButton("Previous mistake", earlier)
        mistakeButton("Next mistake", later)
    }

    private func mistakeButton(_ title: String, _ target: Int?) -> some View {
        Button {
            if let target { ask(target) }
        } label: {
            Text(title).lineLimit(1).fixedSize().frame(maxWidth: .infinity)
        }
        .buttonStyle(.secondaryAction)
        .disabled(target == nil)
    }

    // "Show the best move": VoiceOver hears it, since the button that had its focus is gone.
    private func showAnswer(_ evals: GameEvals) {
        withAnimation(reduceMotion ? nil : .easeOut(duration: 0.2)) {
            asked = (at: ply, shown: true)
        }
        if let san = evals.shown(ply)?.sans.first?.first {
            Announce.say("Best was \(InsightText.spokenNumbered(ply, san)).")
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
        // The position already on the board (a tap on the graph or in the list) isn't a step: after
        // "Next mistake" it must not give the answer away.
        guard next != ply else { return }
        speakStep = spoken
        withAnimation(reduceMotion ? nil : .easeOut(duration: 0.2)) {
            ply = next
            asked = nil  // moving on shows everything again
        }
    }

    private func ask(_ p: Int) {
        speakStep = true
        withAnimation(reduceMotion ? nil : .easeOut(duration: 0.2)) {
            ply = p
            asked = (at: p, shown: false)
        }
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
        // After a mistake button only the question, never what the line or Lichess plays.
        if let asked, asked.at == ply {
            guard !asked.shown, let j = judge(ply, game, plies, evals) else { return "" }
            return GamePositionNote.question(ply, plies[ply].san, j.verdict)
        }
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

// MARK: - Parts

// "Newer game" and "Older game" in the navigation bar, as Mail steps through messages: the games
// beside this one in the list, with its filters. Each takes this screen's place, so Back still
// goes to the list. Its own view, so stepping through moves doesn't search the list again.
private struct GameNeighbours: View {
    let id: String
    let nav: Navigator
    private let model = YourGamesModel.shared

    var body: some View {
        let next = model.neighbours(of: id)
        button("Newer game", "chevron.up", next.newer)
        // The last game known isn't the last there is until the whole history has been read: the
        // button comes with the older ones, or asks for them again.
        if next.older == nil && !model.finished && model.loading {
            ProgressView()
                .controlSize(.small)
                .accessibilityLabel("Older game")
                .accessibilityValue("Still loading older games")
        } else if next.older == nil && model.missingOlder {
            Button("Older game: Try again", systemImage: "arrow.clockwise") {
                guard let username = ProgressStore.shared.chessCom?.username else { return }
                Task { await model.refresh(username) }
            }
        } else {
            button("Older game", "chevron.down", next.older)
        }
    }

    private func button(_ label: String, _ icon: String, _ target: String?) -> some View {
        Button(label, systemImage: icon) {
            guard let target else { return }
            nav.replaceTop(.chessComGame(target))
            if let g = model.record(target) {
                Announce.say("\(GameText.result(g)) against \(GameText.player(g.opponent))")
            }
        }
        .disabled(target == nil)
    }
}

// The best moves for the position on the board: our line's move while the game is still on it
// ("Chesshouse plays ♘f3"), then Lichess's top moves as figurine lines with their evaluations.
// It keeps the height of three lines whatever it holds, so nothing moves as evaluations arrive,
// and never shows a spinner: a quiet sentence says what's happening instead. The lesson's
// explanation of our move comes last, since only it varies in height. After "Next mistake" all of
// it waits for "Show the best move".
private struct BestMovesPanel: View {
    let ply: Int  // 0-based ply of the move to play from here
    let matched: Bool  // the game followed one of our lines, so our move has a row
    let ours: (san: String, mine: Bool, explanation: String?)?
    let shown: GameEvals.Shown?
    let status: GameEvals.Status
    let ended: String?
    let hidden: Bool  // the learner is thinking: show the button instead of any move
    let onShow: () -> Void

    static let lineMoves = 6
    @ScaledMetric(relativeTo: .body) private var linesHeight: CGFloat = 88
    @ScaledMetric(relativeTo: .body) private var oursHeight: CGFloat = 30

    var body: some View {
        LessonCard {
            VStack(alignment: .leading, spacing: 10) {
                Text("Best moves for \(ply % 2 == 0 ? "White" : "Black")")
                    .font(.ui(15, relativeTo: .subheadline))
                    .foregroundStyle(Color.ch(.mutedForeground))
                    .accessibilityAddTraits(.isHeader)
                if matched {
                    ourMove.frame(minHeight: oursHeight, alignment: .topLeading)
                }
                VStack(alignment: .leading, spacing: 4) {
                    if hidden {
                        Button("Show the best move", action: onShow)
                            .buttonStyle(.secondaryAction)
                            .accessibilityIdentifier("show-best-move")
                    } else if let ended {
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
                    .foregroundStyle(Color.ch(.mutedForeground))
                if !hidden, let ours, ours.mine, let explanation = ours.explanation,
                    !explanation.isEmpty
                {
                    Divider().overlay(Color.ch(.border))
                    FigurineText(size: 18, relativeTo: .body) { f in
                        let why = Text("Why \(InsightText.numbered(ply, ours.san, f))?")
                            .foregroundStyle(Color.ch(.mutedForeground))
                        return Text("\(why) \(explanation)")
                    }
                    .prose(18)
                    .foregroundStyle(Color.ch(.foreground))
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityElement(children: .ignore)
                    .accessibilityLabel(
                        "Why \(InsightText.spokenNumbered(ply, ours.san))? \(explanation)"
                    )
                    .id(explanation)
                    .transition(.opacity)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    // "Chesshouse plays ♘f3" on the learner's turn, "The line goes on with …" on the opponent's.
    @ViewBuilder private var ourMove: some View {
        if hidden {
            Color.clear.frame(height: 1)
        } else if let ours {
            let lead = ours.mine ? "Chesshouse plays" : "The line goes on with"
            FigurineText(size: 20, relativeTo: .body) { f in
                let move = InsightText.numbered(ply, ours.san, f)
                    .foregroundStyle(Color.ch(.primary))
                return Text("\(lead) \(move)")
            }
            .font(.prose(20))
            .foregroundStyle(Color.ch(.foreground))
            .fixedSize(horizontal: false, vertical: true)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel("\(lead) \(InsightText.spokenNumbered(ply, ours.san))")
        } else {
            Text("Our line doesn't cover this position.")
                .font(.prose(17))
                .foregroundStyle(Color.ch(.mutedForeground))
                .fixedSize(horizontal: false, vertical: true)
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
// White's side. Without an evaluation the empty track stays, so nothing moves as evaluations
// arrive. VoiceOver reads it in words ("White is better, +0.8").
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
                    Capsule().fill(Color.ch(.secondary))
                    ZStack(alignment: .leading) {
                        Rectangle().fill(theme.squareDark.color)
                        Rectangle().fill(theme.squareLight.color)
                            .frame(width: geo.size.width * chance)
                    }
                    .opacity(best == nil ? 0 : 1)
                }
                .clipShape(Capsule())
                .overlay(Capsule().stroke(Color.ch(.border), lineWidth: 1))
                .scaleEffect(x: orientation == .white ? 1 : -1)
            }
            .frame(height: 6)
            .animation(reduceMotion ? nil : .easeOut(duration: 0.5), value: chance)
            Text(best.map(MoveVerdicts.evalText) ?? " ")  // " " keeps its height
                .font(.ui(13, relativeTo: .caption).monospacedDigit())
                .foregroundStyle(Color.ch(.mutedForeground))
                .frame(minWidth: 40, alignment: .trailing)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Evaluation")
        .accessibilityValue(best.map(MoveVerdicts.words) ?? "")
        .accessibilityHidden(best == nil)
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
