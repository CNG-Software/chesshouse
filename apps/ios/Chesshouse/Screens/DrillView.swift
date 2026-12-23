// Drill mode (the site's components/lesson/drill-view.tsx and drill-page.tsx): the learner plays
// their side of the line from memory and the app answers with the opponent's moves. A wrong
// (legal) move is a mistake; the second wrong try on the same move shows the answer as an arrow
// (counted as revealed). Finishing grades the line in FSRS through ProgressStore and shows when
// it comes back.
//
// Every learner move with a wrong try or a shown answer is reported as missed, and becomes or
// stays a trouble spot. In practice mode the drill is a short run around one trouble spot: it
// starts two learner moves before it, ends one learner move after it, and updates the trouble
// spots only (recordPractice), never the line's FSRS card.
//
// With `alternatives` (the repertoire drill) the drill is blind: the line isn't named until the
// result, and a learner move that continues another same-side starred line (matching every move
// so far) is right and switches the drill to that line, which is then graded
// (docs/decisions/learning.md, the web's `alternatives`).
import SwiftUI

struct DrillAction {
    let label: String
    let action: () -> Void
}

// The drill screen: which run is showing (Drill again starts a fresh one), and whether it is a
// practice run. A practice ply that no longer matches the lesson falls back to the full drill.
struct DrillScreen: View {
    let opening: Opening
    let line: Line
    var next: DrillAction? = nil  // the review queue's "Next line" / "Finish review"
    var subtitle: String? = nil  // the review queue's "Line 1 of 3, from the Italian Game"
    private let requestedPly: Int?
    private let store = ProgressStore.shared
    @Environment(Navigator.self) private var nav
    @State private var run = 0
    @State private var practice: Int?

    init(
        opening: Opening, line: Line, practicePly: Int? = nil, next: DrillAction? = nil,
        subtitle: String? = nil
    ) {
        self.opening = opening
        self.line = line
        self.next = next
        self.subtitle = subtitle
        requestedPly = practicePly
        _practice = State(
            initialValue: Self.validPractice(practicePly, opening: opening, line: line))
    }

    // The web's drill-page check: the ply must be a learner move, and a spot recorded there
    // must still be the same move (a lesson edit can shift it).
    @MainActor private static func validPractice(_ ply: Int?, opening: Opening, line: Line) -> Int?
    {
        guard let ply, ply >= 0, ply < line.steps.count else { return nil }
        let step = line.steps[ply]
        let spot = ProgressStore.shared.state.lines[lineKey(opening.slug, line.id)]?.trouble?
            .spots[String(ply)]
        if step.color != opening.side || (spot != nil && spot?.uci != step.uci) { return nil }
        return ply
    }

    var body: some View {
        let inReview = nav === AppRouter.shared.review
        DrillView(
            opening: opening, line: line, practice: practice, next: next,
            back: DrillAction(label: "Back to the \(opening.name)") {
                nav.backToOpening(opening.slug)
            },
            practiceBack: inReview
                ? DrillAction(label: "Back to Review") { nav.popToRoot() }
                : DrillAction(label: "Back to the \(opening.name)") {
                    nav.backToOpening(opening.slug)
                },
            onRetry: { run += 1 },
            onWholeLine: {
                practice = nil
                run += 1
            }
        )
        .id("\(run)-\(practice ?? -1)")
        .navigationTitle(line.name)
        .navigationBarTitleDisplayMode(.inline)
        // A focused flow: the tab bar would float over the move list and the result's
        // actions, so lesson screens hide it (the review session uses DrillScreen too).
        .toolbar(.hidden, for: .tabBar)
        .toolbar {
            ToolbarItem(placement: .principal) {
                VStack(spacing: 0) {
                    Text(line.name)
                        .font(.display(18, relativeTo: .headline, weight: .semibold))
                        .lineLimit(1)
                    Text(
                        subtitle
                            ?? (practice == nil ? "Drill from memory" : "Practise a trouble spot")
                    )
                    .font(.ui(12, relativeTo: .caption))
                    .foregroundStyle(Color.ch(.mutedForeground))
                    .lineLimit(1)
                }
                .accessibilityElement(children: .combine)
            }
        }
        .onAppear {
            // A spot recorded for another move, or past the end of a now shorter line, means the
            // lesson changed since: drop it.
            guard let ply = requestedPly else { return }
            let key = lineKey(opening.slug, line.id)
            if let spot = store.state.lines[key]?.trouble?.spots[String(ply)],
                ply >= line.steps.count || spot.uci != line.steps[ply].uci
            {
                store.dropTrouble(key, ply: ply)
            }
        }
    }
}

private struct PracticeOutcome {
    let clean: Bool  // the whole run was right first time
    let troubleMissed: Bool  // the trouble move itself was missed
    let othersMissed: Int  // other moves in the window that slipped
    let hadSpot: Bool  // it was a trouble spot when the run started
    let left: Bool  // it is no longer a trouble spot
}

struct DrillView: View {
    let opening: Opening
    let line: Line  // the line the run starts on; `target` is the one being drilled
    let practice: Int?
    let next: DrillAction?
    let back: DrillAction
    let practiceBack: DrillAction
    let onRetry: () -> Void
    let onWholeLine: () -> Void
    let alternatives: [DrillTarget]?

    private let store = ProgressStore.shared
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @AppStorage(Prefs.hideDrillMovesKey) private var hideMoves = false

    // The line being drilled. Only a blind drill changes it: the moves played so far are the
    // same in both lines, so the ply carries over.
    @State private var target: DrillTarget
    @State private var viewport: CGFloat = 0  // the scroll view's visible height
    // The room kept under the board on short screens: the ticks and the prompt's first lines.
    @ScaledMetric(relativeTo: .body) private var belowBoard: CGFloat = 260

    @State private var ply: Int
    @State private var mistakes = 0
    @State private var revealed = 0
    @State private var tries = 0  // wrong tries on the current move
    @State private var hint = false
    @State private var flash: BoardFlash?
    @State private var shake = 0  // bumps on each wrong move, restarting the shake
    @State private var recorded = false
    @State private var missedPlies = Set<Int>()  // learner plies missed in this run
    @State private var nextReview: String?
    @State private var added: [MoveRef] = []  // full drill: missed moves now trouble spots
    @State private var outcome: PracticeOutcome?
    @State private var glow = false  // the perfect drill's brass flash round the board

    private static let opponentDelay: Duration = .milliseconds(550)

    init(
        opening: Opening, line: Line, practice: Int?, next: DrillAction?, back: DrillAction,
        practiceBack: DrillAction, onRetry: @escaping () -> Void,
        onWholeLine: @escaping () -> Void, alternatives: [DrillTarget]? = nil
    ) {
        self.opening = opening
        self.line = line
        self.practice = practice
        self.next = next
        self.back = back
        self.practiceBack = practiceBack
        self.onRetry = onRetry
        self.onWholeLine = onWholeLine
        self.alternatives = alternatives
        _ply = State(initialValue: Self.window(line.steps, opening.side, practice).from)
        _target = State(
            initialValue: DrillTarget(
                key: lineKey(opening.slug, line.id), slug: opening.slug,
                openingName: opening.name, side: opening.side, line: line))
    }

    // MARK: - Derived

    private var side: Side { opening.side }
    private var current: Line { target.line }
    private var steps: [Step] { current.steps }
    private var key: String { lineKey(target.slug, current.id) }
    private var blind: Bool { alternatives != nil }

    // The practice window around a trouble spot: start at the learner move two learner moves
    // earlier (or at the very start), finish after the learner move that follows it.
    private static func window(_ steps: [Step], _ side: Side, _ practice: Int?) -> (
        from: Int, to: Int
    ) {
        guard let ply = practice else { return (0, steps.count) }
        let mine = steps.indices.filter { steps[$0].color == side }
        guard let k = mine.firstIndex(of: ply) else { return (0, steps.count) }
        let from = k >= 2 ? mine[k - 2] : 0
        let to = k + 1 < mine.count ? mine[k + 1] + 1 : steps.count
        return (from, to)
    }

    private var window: (from: Int, to: Int) { Self.window(steps, side, practice) }
    private var done: Bool { ply >= window.to }
    private var expected: Step? { ply < steps.count ? steps[ply] : nil }
    private var myTurn: Bool { !done && expected?.color == side }
    private var fen: String { ply > 0 ? steps[ply - 1].fenAfter : steps[0].fenBefore }
    private var last: Step? { ply > 0 ? steps[ply - 1] : nil }
    private var perfect: Bool { mistakes == 0 && revealed == 0 }
    // The explanation shown is the latest move the learner made in this run.
    private var explained: Step? {
        steps[window.from..<max(window.from, ply)].last { $0.color == side }
    }

    // MARK: - Body

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                board
                HStack(spacing: 12) {
                    // A blind drill hides the ticks: the line's length would give it away.
                    if blind {
                        Spacer(minLength: 0)
                    } else {
                        PlyTicks(steps: steps, upTo: ply, side: side)
                    }
                    if !done {
                        Button {
                            reveal()
                        } label: {
                            Label("Show me", systemImage: "lightbulb")
                                .font(.ui(15, relativeTo: .subheadline, weight: .medium))
                                .frame(minHeight: 44)
                                .contentShape(Rectangle())
                        }
                        .buttonStyle(.borderless)
                        .foregroundStyle(Color.ch(.foreground))
                        .disabled(!myTurn || hint)
                        .accessibilityIdentifier("drill-show-me")
                    }
                }
                .padding(.horizontal, 4)

                if done, let practice {
                    if let outcome {
                        practiceResult(outcome, trouble: steps[practice], index: practice)
                    }
                } else if done {
                    if recorded { result }
                } else {
                    prompt
                }

                // "Hide moves while drilling" (Settings) keeps the list away until the end.
                if !hideMoves || done {
                    LessonCard {
                        MoveListView(steps: steps, upTo: ply, side: side, hideFuture: !done)
                    }
                }
                Text(tally)
                    .font(.ui(14, relativeTo: .footnote))
                    .foregroundStyle(Color.ch(.mutedForeground))
            }
            .padding(.horizontal, 16)
            .padding(.bottom, 24)
        }
        .onViewportHeight { viewport = $0 }
        .background(Color.ch(.background))
        .onAppear { store.markOpened(opening.slug) }
        // A blind drill that switched to another opening's line has opened that one too.
        .onChange(of: target.slug) { _, slug in store.markOpened(slug) }
        // The opponent replies on its own after a short pause; the end records the run.
        .task(id: ply) {
            if done {
                record()
                return
            }
            guard !myTurn else { return }
            try? await Task.sleep(for: ply == window.from ? .milliseconds(300) : Self.opponentDelay)
            guard !Task.isCancelled else { return }
            ply += 1
            // VoiceOver hears the reply, then whether it's the learner's turn (the web's
            // aria-live prompt).
            let reply = steps[ply - 1]
            Announce.say(
                "\(reply.color == .white ? "White" : "Black") played \(reply.san)."
                    + (myTurn ? " Your move." : ""))
        }
    }

    private var board: some View {
        let arrows = hint && myTurn ? [Arrow(uci: expected!.uci, color: .Y)] : []
        return BoardView(
            fen: fen, orientation: side,
            interaction: myTurn
                ? .play(legal: expected?.legal ?? [], onMove: { onMove($0) }) : .none,
            lastMove: last?.uci, arrows: arrows, flash: flash, shake: shake
        )
        .overlay {
            // A perfect drill: one brass flash round the board (the site's animate-inlay).
            RoundedRectangle(cornerRadius: 16)
                .stroke(Color.ch(.primary), lineWidth: 3)
                .opacity(glow ? 1 : 0)
                .allowsHitTesting(false)
        }
        .frame(maxWidth: LessonBoard.maxSide(viewport: viewport, below: belowBoard))
        .frame(maxWidth: .infinity)
    }

    private var tally: String {
        var s =
            mistakes == 0
            ? "No mistakes so far."
            : "\(StatusText.plural(mistakes, "mistake", "mistakes")) so far."
        if revealed > 0 {
            s += " \(revealed) \(revealed == 1 ? "move was" : "moves were") shown."
        }
        return s
    }

    // MARK: - Moves

    private func onMove(_ uci: String) -> Bool {
        guard myTurn, let expected else { return false }
        let to = String(uci.dropFirst(2).prefix(2))
        // A blind drill: another starred line of this side that continues the moves so far.
        let other =
            uci != expected.uci
            ? alternatives.flatMap {
                RepertoireDrill.continuation($0, played: steps[0..<ply].map(\.uci), uci: uci)
            } : nil
        if uci == expected.uci || other != nil {
            let made = other?.line.steps[ply] ?? expected
            if let other { target = other }
            ply += 1
            tries = 0
            hint = false
            flash = BoardFlash(square: to, good: true)
            Haptics.play(.move)
            Announce.say(
                "Right, \(Figurine.number(index: ply - 1))\(made.san). \(made.comment ?? "")"
            )
            return true
        }
        // The board only calls this for a legal move, so this is a legal but wrong move: a
        // mistake. (Illegal moves snap back without reaching here.)
        missedPlies.insert(ply)
        mistakes += 1
        Sound.play(.wrong)
        Haptics.play(.wrong)
        shake += 1
        flash = BoardFlash(square: to, good: false)
        tries += 1
        if tries >= 2 && !hint {
            reveal()
        } else if !hint {
            Announce.say("Not quite. One more try.")
        }
        return false
    }

    private func reveal() {
        guard !hint, myTurn else { return }
        missedPlies.insert(ply)
        hint = true
        revealed += 1
        // The arrow can't be seen with VoiceOver, so the announcement names the move.
        if let expected { Announce.say("Play the arrowed move, \(expected.san).") }
    }

    private func record() {
        guard !recorded else { return }
        let w = window
        func ref(_ i: Int) -> MoveRef { MoveRef(ply: i, uci: steps[i].uci, san: steps[i].san) }
        let played = (w.from..<w.to).filter { steps[$0].color == side }.map(ref)
        let missed = missedPlies.sorted().map(ref)
        if let practice {
            let id = String(practice)
            let hadSpot = store.state.lines[key]?.trouble?.spots[id] != nil
            store.recordPractice(key, PracticeResult(missed: missed, played: played))
            let spot = store.state.lines[key]?.trouble?.spots[id]
            outcome = PracticeOutcome(
                clean: missed.isEmpty, troubleMissed: missedPlies.contains(practice),
                othersMissed: missed.filter { $0.ply != practice }.count, hadSpot: hadSpot,
                left: spot == nil)
            if missed.isEmpty { celebrate() }
            if let o = outcome {
                let w = practiceWording(o)
                Announce.say(
                    "\(w.title). \(w.before)\(Figurine.number(index: practice))\(steps[practice].san)\(w.after) \(w.others ?? "")"
                )
            }
        } else {
            store.recordDrill(
                key,
                DrillResult(mistakes: mistakes, revealed: revealed, missed: missed, played: played))
            nextReview = StatusText.label(store.status(key), now: store.now())
            let spots = store.state.lines[key]?.trouble?.spots ?? [:]
            added = missed.filter { spots[String($0.ply)] != nil }
            if perfect { celebrate() }
            Announce.say("\(drillTitle). \(nextReview ?? ""). \(drillBody)")
        }
        recorded = true
    }

    private func celebrate() {
        Haptics.play(.perfect)
        guard !reduceMotion else { return }
        withAnimation(.easeOut(duration: 0.12)) { glow = true }
        withAnimation(.easeIn(duration: 0.6).delay(0.25)) { glow = false }
    }

    // MARK: - Prompt

    private var prompt: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(
                myTurn
                    ? tries > 0
                        ? hint ? "Play the arrowed move" : "Not quite. One more try" : "Your move"
                    : "Your opponent replies…"
            )
            .font(.ui(16, relativeTo: .body, weight: .medium))
            .foregroundStyle(myTurn ? Color.ch(.primary) : Color.ch(.mutedForeground))
            .accessibilityIdentifier("drill-prompt")
            if let explained {
                VStack(alignment: .leading, spacing: 8) {
                    HStack(alignment: .firstTextBaseline, spacing: 10) {
                        Image(systemName: "checkmark")
                            .font(.system(size: 20, weight: .semibold))
                            .foregroundStyle(Color.ch(.success))
                            .accessibilityHidden(true)
                        FigurineText(size: 28, relativeTo: .title) { f in
                            let number = Text(
                                verbatim:
                                    "\((explained.ply + 1) / 2).\(explained.color == .black ? ".." : "") "
                            ).foregroundStyle(Color.ch(.mutedForeground))
                            return Text("\(number)\(f.move(explained.san))")
                        }
                        .font(.display(28, relativeTo: .title, weight: .medium))
                        .accessibilityElement(children: .ignore)
                        .accessibilityLabel(
                            "Right: \(Figurine.number(index: explained.ply - 1))\(explained.san)")
                    }
                    if let comment = explained.comment {
                        Text(comment).prose(20)
                            .foregroundStyle(Color.ch(.foreground).opacity(0.9))
                    }
                }
                .id(explained.ply)
                .transition(.opacity)
            } else if let practice {
                let w = window
                let tail =
                    w.from < practice - 3
                    ? " from a few moves earlier."
                    : w.from < practice - 1 ? " from a move earlier." : "."
                FigurineText(size: 22, relativeTo: .title3) { f in
                    Text(
                        "Practise \(Text(verbatim: Figurine.number(index: practice)))\(f.move(steps[practice].san))\(Text(verbatim: tail))"
                    )
                }
                .prose(22)
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(
                    "Practise \(Figurine.number(index: practice))\(steps[practice].san)\(tail)")
            } else if blind {
                Text(
                    "Play your repertoire from memory. Your opponent's moves decide the line."
                )
                .prose(22)
            } else {
                Text(
                    "Play the \(current.name) from memory. Each move you get right shows why it is played."
                )
                .prose(22)
            }
        }
        .animation(reduceMotion ? nil : .easeOut(duration: 0.2), value: explained?.ply)
        .frame(maxWidth: .infinity, minHeight: 150, alignment: .topLeading)
    }

    // MARK: - Results

    private var drillTitle: String {
        perfect ? "Perfect" : revealed > 0 || mistakes >= 2 ? "Keep at it" : "Nearly there"
    }

    private var drillBody: String {
        perfect
            ? "Every move from memory. This line will come back later, spaced further apart each time."
            : revealed > 0 || mistakes >= 2
                ? "This line comes back soon so it sticks. Watching the walkthrough again can help."
                : "One slip. It'll come back a little sooner than a clean run would."
    }

    private var result: some View {
        let title = drillTitle
        let body = drillBody
        return VStack(alignment: .leading, spacing: 12) {
            resultTitle(title, check: perfect)
            if blind {
                Text("That was the \(current.name), \(target.openingName).").prose(24)
                    .accessibilityIdentifier("drill-reveal")
            }
            if let nextReview {
                Text(nextReview)
                    .font(.ui(15, relativeTo: .subheadline))
                    .foregroundStyle(Color.ch(.mutedForeground))
                    .accessibilityIdentifier("drill-next-review")
            }
            Text(body).prose(20).foregroundStyle(Color.ch(.foreground).opacity(0.9))
            if !added.isEmpty {
                FigurineText(size: 15, relativeTo: .subheadline) { f in
                    var list = Text(verbatim: "")
                    for (i, m) in added.enumerated() {
                        let sep = Text(verbatim: i > 0 ? ", " : "")
                        list = Text(
                            "\(list)\(sep)\(Text(verbatim: Figurine.number(index: m.ply)))\(f.move(m.san))"
                        )
                    }
                    return Text("Now in your trouble spots: \(list).")
                }
                .font(.ui(15, relativeTo: .subheadline))
                .foregroundStyle(Color.ch(.mutedForeground))
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(
                    "Now in your trouble spots: "
                        + added.map { "\(Figurine.number(index: $0.ply))\($0.san)" }
                        .joined(separator: ", ") + ".")
            }
            PlansBlock(plans: current.plans).padding(.top, 8)
            ActionRow {
                if let next {
                    Button(next.label, action: next.action).buttonStyle(.primaryAction)
                        .accessibilityIdentifier("drill-next")
                } else {
                    Button(back.label, action: back.action).buttonStyle(.primaryAction)
                }
                Button(action: onRetry) {
                    Label("Drill again", systemImage: "arrow.counterclockwise")
                }
                .buttonStyle(.secondaryAction)
                if perfect {
                    ShareDrillButton(
                        card: ShareCard(
                            openingName: target.openingName, lineName: current.name,
                            fen: fen, lastMove: last?.uci, orientation: side),
                        url: Site.lineURL(slug: target.slug, lineId: current.id, mode: .drill))
                }
            }
            .padding(.top, 6)
        }
        .transition(.opacity)
    }

    // The practice result's wording. The title and first sentence are about the trouble move;
    // slips elsewhere get their own sentence.
    private func practiceWording(_ o: PracticeOutcome) -> (
        fixed: Bool, title: String, before: String, after: String, others: String?
    ) {
        let fixed = !o.troubleMissed
        let title = !fixed ? "Still tricky" : o.left || !o.hadSpot ? "Fixed" : "Got it"
        let (before, after): (String, String) =
            o.troubleMissed
            ? o.hadSpot
                ? ("", " stays in your trouble spots for now. Practise it again in a while.")
                : ("", " is a trouble spot now. Practise it again in a while.")
            : !o.hadSpot || o.left
                ? o.hadSpot ? ("", " has left your trouble spots.") : ("", " from memory.")
                : ("Get ", " right once more and it leaves your trouble spots.")
        let others: String? =
            o.othersMissed == 0
            ? nil
            : o.othersMissed == 1
                ? "Another move slipped, so it's a trouble spot now."
                : "Other moves slipped, so they're trouble spots now."
        return (fixed, title, before, after, others)
    }

    private func practiceResult(_ o: PracticeOutcome, trouble: Step, index: Int) -> some View {
        let w = practiceWording(o)
        let (fixed, title, before, after, others) = (w.fixed, w.title, w.before, w.after, w.others)
        let number = Figurine.number(index: index)
        return VStack(alignment: .leading, spacing: 12) {
            resultTitle(title, check: fixed)
            FigurineText(size: 20) { f in
                Text(
                    "\(Text(verbatim: before))\(Text(verbatim: number))\(f.move(trouble.san))\(Text(verbatim: after))"
                )
            }
            .prose(20)
            .foregroundStyle(Color.ch(.foreground).opacity(0.9))
            .accessibilityElement(children: .ignore)
            .accessibilityLabel("\(before)\(number)\(trouble.san)\(after)")
            if let others {
                Text(others)
                    .font(.ui(15, relativeTo: .subheadline))
                    .foregroundStyle(Color.ch(.mutedForeground))
            }
            PlansBlock(plans: current.plans).padding(.top, 8)
            ActionRow {
                Button(practiceBack.label, action: practiceBack.action).buttonStyle(.primaryAction)
                Button(action: onRetry) {
                    Label("Practise again", systemImage: "arrow.counterclockwise")
                }
                .buttonStyle(.secondaryAction)
                Button("Drill the whole line", action: onWholeLine).buttonStyle(.secondaryAction)
            }
            .padding(.top, 6)
        }
        .transition(.opacity)
    }

    private func resultTitle(_ title: String, check: Bool) -> some View {
        HStack(spacing: 12) {
            if check {
                Image(systemName: "checkmark")
                    .font(.system(size: 28, weight: .semibold))
                    .foregroundStyle(Color.ch(.success))
                    .accessibilityHidden(true)
            }
            Text(title)
                .font(.display(40, relativeTo: .largeTitle, weight: .medium))
                .accessibilityIdentifier("drill-result-title")
        }
        .accessibilityAddTraits(.isHeader)
    }
}
