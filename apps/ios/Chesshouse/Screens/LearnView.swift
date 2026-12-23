// Guided mode (the site's components/lesson/learn-view.tsx): step through a line one move at a
// time and read why each move is played, or press Play and let it narrate itself. Reaching the
// end marks the line as learned. Swiping the board left or right steps forward or back (the board
// takes no moves here, so the swipe can't clash with dragging a piece), and dragging along the
// ticks scrubs through the line.
import SwiftUI

struct LearnView: View {
    let opening: Opening
    let line: Line
    private let store = ProgressStore.shared
    @Environment(Navigator.self) private var nav
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var ply = 0
    @State private var playing = false
    @State private var opened = false  // markOpened once per screen, not on popping back
    @State private var viewport: CGFloat = 0  // the scroll view's visible height
    // The room kept under the board on short screens: ticks, controls and the first lines of
    // the explanation.
    @ScaledMetric(relativeTo: .body) private var belowBoard: CGFloat = 300

    private static let narrate: Duration = .milliseconds(3200)

    private var total: Int { line.steps.count }
    private var step: Step? { ply > 0 ? line.steps[ply - 1] : nil }
    private var atEnd: Bool { ply == total }

    var body: some View {
        let fen = step?.fenAfter ?? line.steps[0].fenBefore
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                BoardView(
                    fen: fen, orientation: opening.side, lastMove: step?.uci,
                    arrows: step?.arrows ?? [], highlights: step?.highlights ?? []
                )
                .frame(maxWidth: LessonBoard.maxSide(viewport: viewport, below: belowBoard))
                .frame(maxWidth: .infinity)
                .simultaneousGesture(swipe)

                PlyTicks(steps: line.steps, upTo: ply, side: opening.side) { jump($0) }
                    .padding(.horizontal, 4)
                controls
                narration
                if atEnd { ending }
                LessonCard {
                    MoveListView(steps: line.steps, upTo: ply, side: opening.side) { jump($0) }
                }
            }
            .padding(.horizontal, 16)
            .padding(.bottom, 24)
        }
        .onViewportHeight { viewport = $0 }
        .background(Color.ch(.background))
        .navigationTitle(line.name)
        .navigationBarTitleDisplayMode(.inline)
        // A focused flow: the tab bar would float over the move list, so lesson screens
        // hide it.
        .toolbar(.hidden, for: .tabBar)
        .onAppear {
            guard !opened else { return }
            opened = true
            store.markOpened(opening.slug)
        }
        // VoiceOver hears each move and its narration as the line steps on (the web's
        // aria-live region).
        .onChange(of: ply) { _, _ in Announce.say(speech) }
        .onChange(of: atEnd, initial: true) { _, end in
            if end { store.markLearned(lineKey(opening.slug, line.id)) }
        }
        // Narration: advance on a timer until the end.
        .task(id: playing ? ply : -1) {
            guard playing else { return }
            if atEnd {
                playing = false
                return
            }
            try? await Task.sleep(for: ply == 0 ? .milliseconds(500) : Self.narrate)
            if !Task.isCancelled && playing { go(ply + 1) }
        }
        .sensoryFeedback(.selection, trigger: ply)
    }

    // What VoiceOver says for the current step: the move and why, or the line's intro.
    private var speech: String {
        guard let step else {
            return
                "\(line.catalogName). \(line.intro ?? "Step through the line to see each move and the idea behind it.")"
        }
        let who =
            step.color == opening.side
            ? "Your move" : step.color == .white ? "White plays" : "Black plays"
        let why = step.comment ?? "The natural reply. Keep going."
        let end = atEnd ? " Plans from here. \(line.plans)" : ""
        return "\(who), \(Figurine.number(index: step.ply - 1))\(step.san). \(why)\(end)"
    }

    private func go(_ p: Int) {
        let next = max(0, min(total, p))
        withAnimation(reduceMotion ? nil : .easeOut(duration: 0.2)) { ply = next }
    }

    private func jump(_ p: Int) {
        playing = false
        go(p)
    }

    // A mostly horizontal swipe of at least 40pt: left for the next move, right for the
    // previous one. Vertical drags are left to the scroll view.
    private var swipe: some Gesture {
        DragGesture(minimumDistance: 20).onEnded { v in
            let dx = v.translation.width
            let dy = v.translation.height
            guard abs(dx) >= 40, abs(dx) > abs(dy) * 1.5 else { return }
            if dx < 0 {
                if !atEnd { jump(ply + 1) }
            } else if ply > 0 {
                jump(ply - 1)
            }
        }
    }

    // MARK: - Controls

    private var controls: some View {
        HStack(spacing: 12) {
            control("backward.end.fill", "Start", disabled: ply == 0) { jump(0) }
            control("chevron.left", "Previous move", disabled: ply == 0) { jump(ply - 1) }
            Button {
                if atEnd {
                    go(0)
                    playing = true
                } else {
                    playing.toggle()
                }
            } label: {
                Image(systemName: playing ? "pause.fill" : "play.fill")
                    .font(.system(size: 18, weight: .semibold))
                    .frame(width: 30, height: 30)
                    .contentTransition(.symbolEffect(.replace))
            }
            .buttonStyle(.glass)
            .buttonBorderShape(.circle)
            .controlSize(.large)
            .accessibilityLabel(playing ? "Pause narration" : "Play the line")
            .accessibilityAddTraits(playing ? .isSelected : [])
            Button {
                jump(ply + 1)
            } label: {
                Image(systemName: "chevron.right")
                    .font(.system(size: 18, weight: .semibold))
                    .foregroundStyle(Color.ch(.primaryForeground))
                    .frame(width: 30, height: 30)
            }
            .buttonStyle(.glassProminent)
            .buttonBorderShape(.circle)
            .controlSize(.large)
            .disabled(atEnd)
            .accessibilityLabel("Next move")
            control("forward.end.fill", "End", disabled: atEnd) { jump(total) }
        }
        .frame(maxWidth: .infinity)
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Step through the line")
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

    // MARK: - Narration

    @ViewBuilder private var narration: some View {
        Group {
            if let step {
                let mine = step.color == opening.side
                VStack(alignment: .leading, spacing: 8) {
                    HStack(alignment: .firstTextBaseline, spacing: 12) {
                        Text(
                            mine ? "Your move" : "\(step.color == .white ? "White" : "Black") plays"
                        )
                        .font(.ui(15, relativeTo: .subheadline))
                        .foregroundStyle(Color.ch(.mutedForeground))
                        FigurineText(size: 32, relativeTo: .title) { f in
                            let number = Text(
                                verbatim:
                                    "\((step.ply + 1) / 2).\(step.color == .black ? ".." : "") "
                            ).foregroundStyle(Color.ch(.mutedForeground))
                            let move = f.move(step.san).foregroundStyle(
                                mine ? Color.ch(.primary) : Color.ch(.foreground))
                            return Text("\(number)\(move)")
                        }
                        .font(.display(32, relativeTo: .title, weight: .medium))
                        .accessibilityElement(children: .ignore)
                        .accessibilityLabel(
                            "\(Figurine.number(index: step.ply - 1))\(step.san)")
                    }
                    if let comment = step.comment {
                        Text(comment).prose(20)
                            .foregroundStyle(Color.ch(.foreground).opacity(0.9))
                    } else {
                        Text("The natural reply. Keep going.").prose(20)
                            .foregroundStyle(Color.ch(.mutedForeground))
                    }
                }
            } else {
                VStack(alignment: .leading, spacing: 10) {
                    Text(line.catalogName)
                        .font(.ui(15, relativeTo: .subheadline))
                        .foregroundStyle(Color.ch(.mutedForeground))
                    Text(
                        line.intro
                            ?? "Step through the line to see each move and the idea behind it."
                    )
                    .prose(22)
                    .foregroundStyle(Color.ch(.foreground))
                    ActionRow {
                        Button {
                            playing = true
                        } label: {
                            Label("Play the line", systemImage: "play.fill")
                        }
                        .buttonStyle(.primaryAction)
                        Button("Step through it myself") { jump(1) }
                            .buttonStyle(.secondaryAction)
                    }
                    .padding(.top, 6)
                }
            }
        }
        .id(ply)
        .transition(.opacity)
        .frame(maxWidth: .infinity, minHeight: 150, alignment: .topLeading)
        .accessibilityElement(children: .contain)
    }

    private var ending: some View {
        VStack(alignment: .leading, spacing: 16) {
            PlansBlock(plans: line.plans)
            ActionRow {
                Button("Drill it from memory") {
                    nav.push(.drill(lineKey(opening.slug, line.id)))
                }
                .buttonStyle(.primaryAction)
                Button("Watch again") { jump(0) }
                    .buttonStyle(.secondaryAction)
            }
        }
        .transition(.opacity)
    }
}
