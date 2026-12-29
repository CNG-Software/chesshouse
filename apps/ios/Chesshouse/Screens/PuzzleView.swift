// One puzzle (the site's components/puzzles/puzzle-view.tsx). The opponent's move plays, then the
// learner finds every move of the solution and the app answers in between. Feedback is Drill's:
// an illegal move just snaps back; a legal wrong one shakes, and the second one, or "Show me",
// draws the answer, which the learner then plays. On the last move any checkmate counts.
//
// PuzzleSession holds the rules; this draws them. The result is recorded once: a miss as soon as
// it happens (leaving then doesn't undo it), a clean solve with the last move. The puzzle's idea
// shows only at the end. The buttons sit right under the board in every state, so nothing moves
// between the prompt and the answer. Give it `.id(puzzle.id)`.
import SwiftUI

struct PuzzleView: View {
    let puzzle: Puzzle
    let openingName: String?  // when the run mixes openings
    let next: DrillAction
    let onSolved: (_ clean: Bool) -> Void

    private let store = ProgressStore.shared
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var session: PuzzleSession
    @State private var flash: BoardFlash?
    @State private var shake = 0  // bumps on each wrong move, restarting the shake
    @State private var note: String?  // when it comes back, once solved
    @State private var viewport: CGFloat = 0
    // The room kept under the board on short screens: the buttons and the prompt.
    @ScaledMetric(relativeTo: .body) private var belowBoard: CGFloat = 240

    private static let firstMoveDelay: Duration = .milliseconds(700)
    private static let replyDelay: Duration = .milliseconds(550)

    init(
        puzzle: Puzzle, openingName: String? = nil, next: DrillAction,
        onSolved: @escaping (_ clean: Bool) -> Void
    ) {
        self.puzzle = puzzle
        self.openingName = openingName
        self.next = next
        self.onSolved = onSolved
        _session = State(initialValue: PuzzleSession(puzzle))
    }

    private var sideName: String { session.side == .white ? "White" : "Black" }
    private var opponentName: String { session.side == .white ? "Black" : "White" }
    private var toPlay: String {
        "\(sideName) to play. Find the \(session.underWay ? "next" : "best") move."
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                board
                actions.padding(.horizontal, 4)
                Group {
                    if session.done { result } else { prompt }
                }
                .padding(.horizontal, 4)
                .frame(maxWidth: .infinity, minHeight: 150, alignment: .topLeading)
                .animation(reduceMotion ? nil : .easeOut(duration: 0.2), value: session.done)
            }
            .padding(.horizontal, 16)
            .padding(.bottom, 24)
        }
        .onViewportHeight { viewport = $0 }
        .background(Color.ch(.background))
        // The opponent moves on its own after a short pause.
        .task(id: session.played) {
            guard !session.done, !session.myTurn else { return }
            try? await Task.sleep(
                for: session.played == 0 ? Self.firstMoveDelay : Self.replyDelay)
            guard !Task.isCancelled, let step = session.reply() else { return }
            Announce.say("\(opponentName) played \(session.number(step))\(step.san). \(toPlay)")
        }
    }

    private var board: some View {
        let expected = session.expected
        let arrows =
            session.hint && session.myTurn ? [Arrow(uci: expected!.uci, color: .Y)] : []
        return BoardView(
            fen: session.fen, orientation: session.side,
            interaction: session.myTurn
                ? .play(legal: expected?.legal ?? [], onMove: { onMove($0) }) : .none,
            lastMove: session.lastMove, arrows: arrows, flash: flash, shake: shake
        )
        .frame(maxWidth: LessonBoard.maxSide(viewport: viewport, below: belowBoard))
        .frame(maxWidth: .infinity)
    }

    @ViewBuilder private var actions: some View {
        if session.done {
            ActionRow {
                Button(next.label, action: next.action)
                    .buttonStyle(.primaryAction)
                    .accessibilityIdentifier("puzzle-next")
                if let url = URL(string: puzzle.gameUrl) {
                    // Short, so both buttons stay on one row on a 375pt phone and the result
                    // doesn't drop.
                    Link("Game on Lichess", destination: url)
                        .buttonStyle(.secondaryAction)
                        .accessibilityLabel("See the game on Lichess")
                        .accessibilityIdentifier("puzzle-game")
                }
            }
        } else {
            HStack {
                Spacer(minLength: 0)
                Button {
                    reveal()
                } label: {
                    Label("Show me", systemImage: "lightbulb")
                        .font(.ui(15, relativeTo: .subheadline, weight: .medium))
                        .frame(minHeight: 46)  // as tall as the buttons that take its place
                        .contentShape(Rectangle())
                }
                .buttonStyle(.borderless)
                .foregroundStyle(Color.ch(.foreground))
                .disabled(!session.myTurn || session.hint)
                .accessibilityIdentifier("puzzle-show-me")
            }
        }
    }

    // MARK: - Moves

    private func onMove(_ uci: String) -> Bool {
        let to = String(uci.dropFirst(2).prefix(2))
        let wasClean = session.clean
        switch session.play(uci) {
        case .right:
            flash = BoardFlash(square: to, good: true)
            if session.done {
                finish()
            } else {
                Haptics.play(.move)
                Announce.say("Right.")
            }
            return true
        case .wrong(let shown):
            if wasClean { record(clean: false) }
            Sound.play(.wrong)
            Haptics.play(.wrong)
            shake += 1
            flash = BoardFlash(square: to, good: false)
            if shown {
                announceAnswer()
            } else if !session.hint {
                Announce.say("Not quite. One more try.")
            }
            return false
        case .ignored:
            return false
        }
    }

    private func reveal() {
        let wasClean = session.clean
        guard session.show() else { return }
        if wasClean { record(clean: false) }
        announceAnswer()
    }

    private func record(clean: Bool) {
        store.recordPuzzle(PuzzleRef(id: puzzle.id, slug: puzzle.slug), clean: clean)
    }

    // The arrow can't be seen with VoiceOver, so the announcement names the move.
    private func announceAnswer() {
        if let expected = session.expected {
            Announce.say("Play the arrowed move, \(expected.san).")
        }
    }

    private func finish() {
        let clean = session.clean
        let before = store.state.puzzles?[puzzle.id]
        if clean { record(clean: true) }
        note = PuzzleText.note(
            clean: clean, before: before, after: store.state.puzzles?[puzzle.id],
            now: store.now())
        Haptics.play(clean ? .perfect : .move)
        Announce.say(
            (clean ? ["Solved.", note] : [resultTitle]).compactMap { $0 }.joined(separator: " ")
                + " \(puzzle.idea)")
        onSolved(clean)
    }

    // MARK: - Prompt

    private var prompt: some View {
        VStack(alignment: .leading, spacing: 8) {
            if let openingName {
                Text("From the \(openingName)")
                    .font(.ui(14, relativeTo: .subheadline))
                    .foregroundStyle(Color.ch(.mutedForeground))
            }
            status
                .font(.ui(16, relativeTo: .body, weight: .medium))
                .foregroundStyle(
                    session.tries > 0 ? Color.ch(.primary) : Color.ch(.mutedForeground)
                )
                .accessibilityIdentifier("puzzle-status")
            if session.myTurn {
                Text(session.hint ? "Play the arrowed move." : toPlay)
                    .prose(22)
                    .foregroundStyle(Color.ch(.foreground))
                    // VoiceOver can't see the arrow, so the label names the move.
                    .accessibilityLabel(
                        session.hint
                            ? "Play the arrowed move, \(session.expected?.san ?? "")." : toPlay
                    )
                    .accessibilityIdentifier("puzzle-prompt")
                    .transition(.opacity)
            }
        }
        .animation(reduceMotion ? nil : .easeOut(duration: 0.2), value: session.played)
    }

    @ViewBuilder private var status: some View {
        if !session.myTurn {
            Text(
                session.underWay ? "Right. \(opponentName) replies…" : "\(opponentName) moves…")
        } else if session.tries > 0 {
            Text(session.hint ? "Not quite." : "Not quite. One more try.")
        } else if let step = session.last {
            let number = session.number(step)
            FigurineText(size: 16) { f in
                Text("\(opponentName) played \(Text(verbatim: number))\(f.move(step.san))")
            }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel("\(opponentName) played \(number)\(step.san)")
        }
    }

    // MARK: - Result

    private var resultTitle: String { session.clean ? "Solved" : note ?? "Now you've seen it." }

    private var result: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 12) {
                if session.clean {
                    Image(systemName: "checkmark")
                        .font(.system(size: 24, weight: .semibold))
                        .foregroundStyle(Color.ch(.success))
                        .accessibilityHidden(true)
                }
                Text(resultTitle)
                    .font(.display(32, relativeTo: .largeTitle, weight: .medium))
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier("puzzle-result-title")
            }
            .accessibilityAddTraits(.isHeader)
            if session.clean, let note {
                Text(note)
                    .font(.ui(15, relativeTo: .subheadline))
                    .foregroundStyle(Color.ch(.mutedForeground))
                    .accessibilityIdentifier("puzzle-note")
            }
            Text(puzzle.idea)
                .prose(20)
                .foregroundStyle(Color.ch(.foreground).opacity(0.9))
                .accessibilityIdentifier("puzzle-idea")
            FigurineText(size: 18) { solution($0) }
                .font(.prose(18))
                .lineSpacing(4)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(session.spokenSolution)
                .accessibilityIdentifier("puzzle-solution")
            if let san = session.otherMate?.move.san {
                FigurineText(size: 15, relativeTo: .subheadline) { f in
                    Text("Your \(f.move(san)) is checkmate too.")
                }
                .accessibilityElement(children: .ignore)
                .accessibilityLabel("Your \(san) is checkmate too.")
                .font(.ui(15, relativeTo: .subheadline))
                .foregroundStyle(Color.ch(.mutedForeground))
            }
        }
        .transition(.opacity)
    }

    // The solution from the learner's first move, their own moves in the primary colour.
    private func solution(_ f: Figurine) -> Text {
        var text = Text(verbatim: "")
        for (i, m) in session.solution.enumerated() {
            let gap = Text(verbatim: i > 0 ? " " : "")
            let number = Text(verbatim: m.number).foregroundStyle(Color.ch(.mutedForeground))
            let move = f.move(m.san)
                .foregroundStyle(m.mine ? Color.ch(.primary) : Color.ch(.foreground))
            text = Text("\(text)\(gap)\(number)\(move)")
        }
        return text
    }
}
