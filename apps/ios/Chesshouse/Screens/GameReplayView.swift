// One of the learner's Chess.com games on the board (the site's components/review/
// game-viewer.tsx), from "Your games". The moves are replayed by Games/GameReplay.swift, the
// app's one piece of chess-rule code, which only reads games already played. It opens on the
// position before the move where the game left our line: the learner's own exit gets the line's
// move as the green arrow and "Practise move N"; an opponent's exit a quieter note. Nothing plays
// on its own: step with the buttons, the track under the board, a swipe on the board, or a move
// in the list.
import SwiftUI

struct GameReplayView: View {
    let id: String
    @State private var game: LoadedGame?
    @State private var ply = 0
    @Environment(Navigator.self) private var nav
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var viewport: CGFloat = 0
    // The room kept under the board on short screens: ticks, controls and the callout.
    @ScaledMetric(relativeTo: .body) private var belowBoard: CGFloat = 280

    @State private var loaded = false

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
                    if let plies = game.plies {
                        replay(game, plies)
                    } else {
                        unreadable(game)
                    }
                    links(game)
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
        .onAppear {
            guard !loaded else { return }
            game = LoadedGame.load(id)
            ply = game?.startPly ?? 0
            loaded = true
        }
        .onChange(of: ply) { _, _ in Announce.say(speech) }
        .sensoryFeedback(.selection, trigger: ply)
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

    // MARK: - Board and moves

    @ViewBuilder private func replay(_ g: LoadedGame, _ plies: [ReplayPly]) -> some View {
        let fen = ply > 0 ? plies[ply - 1].fen : LoadedGame.startFen
        BoardView(
            fen: fen, orientation: g.record.color, lastMove: ply > 0 ? plies[ply - 1].uci : nil,
            arrows: arrows(g)
        )
        .frame(maxWidth: LessonBoard.maxSide(viewport: viewport, below: belowBoard))
        .frame(maxWidth: .infinity)
        .simultaneousGesture(swipe(plies.count))

        GameScrubber(total: plies.count, upTo: ply, exit: g.verdict.leftPly) {
            jump($0, plies.count)
        }
        .padding(.horizontal, 4)
        controls(plies.count)
        callout(g)
        LessonCard {
            GameMoveList(
                plies: plies, upTo: ply, side: g.record.color, inBook: g.bookLength
            ) { jump($0, plies.count) }
        }
    }

    // The line's move at the learner's exit, as "our idea".
    private func arrows(_ g: LoadedGame) -> [Arrow] {
        guard let exit = g.verdict.leftPly, ply == exit, g.verdict.leftBy == .you,
            let (_, line) = g.line, exit < line.steps.count
        else { return [] }
        return [Arrow(uci: line.steps[exit].uci, color: .G)]
    }

    // At the exit: what was played and what the line plays. Elsewhere, a way back to it.
    @ViewBuilder private func callout(_ g: LoadedGame) -> some View {
        let v = g.verdict
        if let exit = v.leftPly, let played = v.played, let expected = v.expected {
            if ply == exit && v.leftBy == .you {
                VStack(alignment: .leading, spacing: 12) {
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
                    if let key = v.lineKey {
                        Button("Practise move \(InsightText.moveNo(exit))") {
                            nav.push(.practice(key, ply: exit))
                        }
                        .buttonStyle(.secondaryAction)
                    }
                }
                .transition(.opacity)
            } else if ply == exit {
                FigurineText(size: 16, relativeTo: .callout) { f in
                    Text(
                        "Your opponent left the book here with \(InsightText.numbered(exit, played, f))."
                    )
                }
                .font(.ui(16, relativeTo: .callout))
                .foregroundStyle(Color.ch(.mutedForeground))
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(
                    "Your opponent left the book here with \(InsightText.spokenNumbered(exit, played))."
                )
            } else {
                Button {
                    jump(exit, Int.max)
                } label: {
                    Text(
                        v.leftBy == .you
                            ? "Go to move \(InsightText.moveNo(exit)), where you left the line"
                            : "Go to move \(InsightText.moveNo(exit)), where your opponent left the line"
                    )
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

    private func jump(_ p: Int, _ total: Int) {
        let limit = min(total, game?.plies?.count ?? 0)
        let next = max(0, min(limit, p))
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

    // What VoiceOver says on each step: the move, and the callout at the exit.
    private var speech: String {
        guard let game, let plies = game.plies else { return "" }
        guard ply > 0 else { return "The starting position." }
        let p = plies[ply - 1]
        let mine = (ply % 2 == 1) == (game.record.color == .white)
        var out = "\(mine ? "You" : "Your opponent"), \(Figurine.number(index: ply - 1))\(p.san)."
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

    private var missing: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("This game isn't saved on this phone.")
                .font(.display(24, relativeTo: .title2, weight: .medium))
                .foregroundStyle(Color.ch(.foreground))
            Text("Open Your games and refresh, then try again.")
                .font(.ui(16, relativeTo: .callout))
                .foregroundStyle(Color.ch(.mutedForeground))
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
    static let startFen = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"

    let record: GameRecord
    let plies: [ReplayPly]?  // nil: a move couldn't be read
    let verdict: GameVerdict
    let line: (Opening, Line)?  // the line it followed, when it reached one of ours
    let bookLength: Int  // plies played along that line
    let startPly: Int  // the position before the exit move, else the start

    @MainActor static func load(_ id: String) -> LoadedGame? {
        let model = YourGamesModel.shared
        let username = ProgressStore.shared.chessCom?.username
        guard
            let record = model.record(id)
                ?? username.flatMap({ ChessComClient.findGame(username: $0, id: id) })
        else { return nil }
        let verdict = model.verdict(id) ?? GameInsights.verdict(record.input, model.book)
        let plies = GameReplay.replay(record.sans)
        let line = verdict.lineKey.flatMap { ContentStore.shared.line(forKey: $0) }
        let book =
            verdict.leftPly ?? line.map { min($0.1.steps.count, record.sans.count) } ?? 0
        return LoadedGame(
            record: record, plies: plies, verdict: verdict, line: line, bookLength: book,
            startPly: min(verdict.leftPly ?? 0, plies?.count ?? 0))
    }
}

// MARK: - Parts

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
// learner's own moves along our line are primary ("in book"), moves still to come faint.
private struct GameMoveList: View {
    let plies: [ReplayPly]
    let upTo: Int
    let side: Side
    let inBook: Int
    let onJump: (Int) -> Void

    var body: some View {
        let rows = stride(from: 0, to: plies.count, by: 2).map { $0 }
        LazyVGrid(
            columns: [
                GridItem(.fixed(34), spacing: 6, alignment: .trailing),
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
        let color: Color =
            !played
            ? Color.ch(.faintForeground)
            : mine && i < inBook ? Color.ch(.primary) : Color.ch(.foreground)
        return Button {
            onJump(n)
        } label: {
            Move(san: plies[i].san, size: 17, relativeTo: .body)
                .font(.prose(17, relativeTo: .body))
                .foregroundStyle(color)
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
            "\(Figurine.number(index: i))\(plies[i].san)\(i < inBook ? ", in book" : "")"
        )
        .accessibilityAddTraits(current ? .isSelected : [])
    }
}
