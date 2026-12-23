// The first run: what to build, the learner's level, then a starter repertoire to star.
// Owner: `screens`. RootView shows it as a full-screen cover bound to `router.welcomeShown`.
// Nothing is written until "Star these and start": stars go through ProgressStore (so they
// sync), and the "seen it" flag is a device preference (Prefs.welcomedKey).
import SwiftUI

struct WelcomeView: View {
    private enum Step: Int, CaseIterable { case plan, level, picks }

    private let store = ProgressStore.shared
    private let router = AppRouter.shared
    @AppStorage(Prefs.welcomedKey) private var welcomed = false
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    @State private var step = Step.plan
    @State private var forward = true  // the direction of the last step change, for the slide
    @State private var plan: StarterPlan?
    @State private var level: Level?
    @State private var off: Set<String> = []  // picks the learner turned off

    private var picks: [Opening] {
        guard let plan, let level else { return [] }
        return StarterRepertoire.pick(ContentStore.shared.openings, plan: plan, level: level)
    }

    private var chosen: [Opening] { picks.filter { !off.contains($0.slug) } }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 28) {
                    StepTicks(current: step.rawValue, count: Step.allCases.count)
                    Group {
                        switch step {
                        case .plan: planStep
                        case .level: levelStep
                        case .picks: picksStep
                        }
                    }
                    .id(step)
                    .transition(stepTransition)
                }
                .padding(.horizontal, 20)
                .padding(.top, 8)
                .padding(.bottom, 24)
                .frame(maxWidth: 560, alignment: .leading)
                .frame(maxWidth: .infinity)
            }
            .scrollIndicators(.hidden)
            .background(Color.ch(.background).ignoresSafeArea())
            .safeAreaInset(edge: .bottom) {
                if step == .picks { startBar }
            }
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                if step != .plan {
                    ToolbarItem(placement: .topBarLeading) {
                        Button {
                            go(to: Step(rawValue: step.rawValue - 1) ?? .plan)
                        } label: {
                            Label("Back", systemImage: "chevron.left")
                        }
                        .accessibilityIdentifier("welcome-back")
                    }
                }
                ToolbarItem(placement: .topBarTrailing) {
                    Button("Skip") { skip() }
                        .accessibilityHint("Closes this and shows every opening")
                        .accessibilityIdentifier("welcome-skip")
                }
            }
        }
        .tint(Color.ch(.primary))
        .sensoryFeedback(.selection, trigger: step)
    }

    // MARK: - Steps

    private var planStep: some View {
        VStack(alignment: .leading, spacing: 20) {
            StepTitle(
                kicker: "Welcome to Chesshouse",
                title: "What do you want to build?",
                detail: "Pick a starting point. You can add any opening later.")
            VStack(spacing: 12) {
                ChoiceCard(
                    title: "A whole repertoire",
                    detail: "An opening for White, and answers to 1.e4 and 1.d4.",
                    selected: plan == .whole
                ) { choose(plan: .whole) }
                ChoiceCard(
                    title: "Openings for White",
                    detail: "What to play when you move first.",
                    selected: plan == .white
                ) { choose(plan: .white) }
                ChoiceCard(
                    title: "Defences for Black",
                    detail: "How to answer 1.e4 and 1.d4.",
                    selected: plan == .black
                ) { choose(plan: .black) }
            }
            Button("I have an account") { signIn() }
                .font(.ui(16, relativeTo: .body, weight: .medium))
                .foregroundStyle(Color.ch(.primary))
                .frame(minHeight: 44)
                .accessibilityHint("Opens settings so you can sign in")
                .accessibilityIdentifier("welcome-account")
        }
    }

    private var levelStep: some View {
        VStack(alignment: .leading, spacing: 20) {
            StepTitle(
                title: "How much do you know?",
                detail: "We'll start you on openings that suit you.")
            VStack(spacing: 12) {
                ChoiceCard(
                    title: "New to openings",
                    detail: "Openings with simple plans to start from.",
                    selected: level == .beginner
                ) { choose(level: .beginner) }
                ChoiceCard(
                    title: "I know the basics",
                    detail: "Openings with more theory to learn.",
                    selected: level == .intermediate
                ) { choose(level: .intermediate) }
            }
        }
    }

    private var picksStep: some View {
        VStack(alignment: .leading, spacing: 20) {
            StepTitle(
                title: picks.count == 1 ? "Start with this one" : "Start with these",
                detail:
                    "Starred openings make up your repertoire. Turn off any you'd rather leave for later."
            )
            if picks.isEmpty {
                Text("There's nothing to suggest yet. Skip to see every opening.")
                    .font(.ui(16, relativeTo: .body))
                    .foregroundStyle(Color.ch(.mutedForeground))
            } else {
                VStack(spacing: 0) {
                    ForEach(Array(picks.enumerated()), id: \.element.slug) { i, o in
                        if i > 0 {
                            Rectangle().fill(Color.ch(.border)).frame(height: 1)
                                .padding(.leading, 86)
                        }
                        PickRow(opening: o, on: !off.contains(o.slug)) { toggle(o) }
                    }
                }
                .background(Color.ch(.card), in: RoundedRectangle(cornerRadius: 14))
                .overlay(RoundedRectangle(cornerRadius: 14).stroke(Color.ch(.border), lineWidth: 1))
            }
        }
    }

    private var startBar: some View {
        Button {
            start()
        } label: {
            Text("Star these and start").frame(maxWidth: .infinity)
        }
        .buttonStyle(.primaryAction)
        .disabled(chosen.isEmpty)
        .accessibilityIdentifier("welcome-start")
        .padding(.horizontal, 20)
        .padding(.top, 10)
        .padding(.bottom, 8)
        .frame(maxWidth: 560)
        .frame(maxWidth: .infinity)
        .background(Color.ch(.background))
    }

    // MARK: - Actions

    private var stepTransition: AnyTransition {
        if reduceMotion { return .identity }
        let insertion: Edge = forward ? .trailing : .leading
        let removal: Edge = forward ? .leading : .trailing
        return .asymmetric(
            insertion: .move(edge: insertion).combined(with: .opacity),
            removal: .move(edge: removal).combined(with: .opacity))
    }

    private func go(to next: Step) {
        forward = next.rawValue > step.rawValue
        if reduceMotion {
            step = next
        } else {
            withAnimation(.snappy(duration: 0.32)) { step = next }
        }
    }

    private func choose(plan p: StarterPlan) {
        if plan != p { off = [] }
        plan = p
        go(to: .level)
    }

    private func choose(level l: Level) {
        if level != l { off = [] }
        level = l
        go(to: .picks)
    }

    private func toggle(_ o: Opening) {
        if off.contains(o.slug) { off.remove(o.slug) } else { off.insert(o.slug) }
    }

    private func start() {
        let picked = chosen
        guard let first = picked.first else { return }
        for o in picked where !store.inRepertoire(o.slug) { store.toggleRepertoire(o.slug) }
        Haptics.play(.move)
        welcomed = true
        router.welcomeShown = false
        router.tab = .openings
        if let line = first.lines.first(where: { $0.kind != .sideline }) ?? first.lines.first {
            router.openings.path = [.opening(first.slug), .learn(lineKey(first.slug, line.id))]
        } else {
            router.openings.path = [.opening(first.slug)]
        }
    }

    private func skip() {
        welcomed = true
        router.welcomeShown = false
    }

    // Settings opens over the cover (RootView presents it there). Signing in brings the
    // account's progress, and RootView closes the cover once there is some; backing out of
    // Settings without signing in returns here.
    private func signIn() {
        router.settingsShown = true
    }
}

// MARK: - Parts

// "For White", "Against 1.e4", "Against 1.d4": the repertoire panel's names for the shelves.
private func shelfTitle(_ id: ShelfID) -> String {
    switch id {
    case .white: "For White"
    case .e4: "Against 1.e4"
    case .d4: "Against 1.d4"
    }
}

// Where the learner is in the three steps, drawn like the lesson's ply ticks.
private struct StepTicks: View {
    let current: Int
    let count: Int
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        HStack(spacing: 4) {
            ForEach(0..<count, id: \.self) { i in
                RoundedRectangle(cornerRadius: 2)
                    .fill(i <= current ? Color.ch(.primary) : Color.ch(.muted))
                    .overlay {
                        if i > current {
                            RoundedRectangle(cornerRadius: 2).stroke(
                                Color.ch(.border), lineWidth: 1)
                        }
                    }
                    .frame(width: 28, height: 6)
            }
        }
        .animation(reduceMotion ? nil : .easeOut(duration: 0.3), value: current)
        .accessibilityElement()
        .accessibilityLabel("Step \(current + 1) of \(count)")
    }
}

private struct StepTitle: View {
    var kicker: String? = nil
    let title: String
    let detail: String

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            if let kicker {
                Text(kicker)
                    .font(.ui(15, relativeTo: .subheadline, weight: .medium))
                    .foregroundStyle(Color.ch(.mutedForeground))
            }
            Text(title)
                .font(.display(34, relativeTo: .largeTitle, weight: .medium))
                .foregroundStyle(Color.ch(.foreground))
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityAddTraits(.isHeader)
            Text(detail)
                .prose(19)
                .foregroundStyle(Color.ch(.mutedForeground))
        }
    }
}

// A large tappable choice: a card with a hairline border, ringed in brass when chosen.
private struct ChoiceCard: View {
    let title: String
    let detail: String
    let selected: Bool
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: 12) {
                VStack(alignment: .leading, spacing: 4) {
                    Text(title)
                        .font(.display(23, relativeTo: .title3, weight: .medium))
                        .foregroundStyle(Color.ch(.foreground))
                    Text(detail)
                        .font(.ui(15, relativeTo: .subheadline))
                        .foregroundStyle(Color.ch(.mutedForeground))
                }
                .fixedSize(horizontal: false, vertical: true)
                Spacer(minLength: 0)
                Image(systemName: "chevron.right")
                    .font(.system(size: 14, weight: .semibold))
                    .foregroundStyle(Color.ch(.faintForeground))
                    .accessibilityHidden(true)
            }
            .padding(.horizontal, 18)
            .padding(.vertical, 16)
            .frame(maxWidth: .infinity, minHeight: 72, alignment: .leading)
            .background(Color.ch(.card), in: RoundedRectangle(cornerRadius: 14))
            .overlay(
                RoundedRectangle(cornerRadius: 14).stroke(
                    selected ? Color.ch(.primary) : Color.ch(.border),
                    lineWidth: selected ? 2 : 1)
            )
            .contentShape(RoundedRectangle(cornerRadius: 14))
        }
        .buttonStyle(PressCardStyle())
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }
}

// A card that presses down on tap (the site's `press`), still with Reduce Motion off only.
private struct PressCardStyle: ButtonStyle {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .scaleEffect(configuration.isPressed && !reduceMotion ? 0.98 : 1)
            .opacity(configuration.isPressed ? 0.9 : 1)
    }
}

// One suggested opening: its key position, name and the shelf it fills, with a star that
// starts on. The whole row toggles the star.
private struct PickRow: View {
    let opening: Opening
    let on: Bool
    let toggle: () -> Void

    var body: some View {
        let key = KeyPosition(opening)
        let shelf = ShelfID.allCases.first { $0.contains(opening) }
        Button(action: toggle) {
            HStack(spacing: 14) {
                MiniBoard(fen: key.fen, orientation: opening.side, arrow: key.arrow)
                    .frame(width: 56, height: 56)
                VStack(alignment: .leading, spacing: 2) {
                    if let shelf {
                        Text(shelfTitle(shelf))
                            .font(.ui(13, relativeTo: .caption))
                            .foregroundStyle(Color.ch(.mutedForeground))
                    }
                    Text(opening.name)
                        .font(.display(21, relativeTo: .title3, weight: .medium))
                        .foregroundStyle(Color.ch(.foreground))
                        .fixedSize(horizontal: false, vertical: true)
                }
                Spacer(minLength: 0)
                Image(systemName: on ? "star.fill" : "star")
                    .font(.system(size: 19, weight: .regular))
                    .foregroundStyle(on ? Color.ch(.primary) : Color.ch(.faintForeground))
                    .frame(width: 44, height: 44)
                    .contentTransition(.symbolEffect(.replace))
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 12)
            .frame(maxWidth: .infinity, alignment: .leading)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .sensoryFeedback(.selection, trigger: on)
        .accessibilityElement()
        .accessibilityLabel(
            [shelf.map(shelfTitle), opening.name].compactMap { $0 }.joined(separator: ", ")
        )
        .accessibilityValue(on ? "Starred" : "Not starred")
        .accessibilityHint(on ? "Leave it out for now" : "Add it to your repertoire")
        .accessibilityAddTraits(.isToggle)
        .accessibilityIdentifier("welcome-pick-\(opening.slug)")
    }
}
