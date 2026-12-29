// The Review tab (the site's components/review/review-view.tsx): the lines whose spaced-
// repetition date has arrived, most overdue first, drilled one after another; what comes back
// next; the puzzles (missed ones that are back, and a mix); and the trouble spots. The queue is
// frozen when a review starts, so finishing a line (which reschedules it) doesn't reshuffle
// what's left. With openings starred, the repertoire drill starts here too.
import SwiftUI

struct ReviewView: View {
    private let store = ProgressStore.shared
    @Bindable private var router = AppRouter.shared
    @Environment(Navigator.self) private var nav
    private let clock = Clock.shared

    var body: some View {
        let now = clock.now
        let due = store.dueKeys().filter { ContentStore.shared.line(forKey: $0) != nil }
        let puzzles = PuzzleSets.due(store).count
        let spots = Array(
            store.troubleSpots().filter { ContentStore.shared.line(forKey: $0.key) != nil }
                .prefix(8))
        List {
            // Due puzzles lead the page, unless there are lines due or only just finished.
            let puzzlesFirst = due.isEmpty && puzzles > 0 && !router.reviewFinished
            if puzzlesFirst { ReviewPuzzlesSection(due: puzzles) }
            if due.isEmpty {
                emptyState(puzzles: puzzles)
            } else {
                Section {
                    ForEach(due, id: \.self) { key in
                        if let (o, l) = ContentStore.shared.line(forKey: key) {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(l.name)
                                    .font(.display(20, relativeTo: .title3, weight: .medium))
                                    .foregroundStyle(Color.ch(.foreground))
                                Text(o.name)
                                    .font(.ui(14, relativeTo: .subheadline))
                                    .foregroundStyle(Color.ch(.mutedForeground))
                            }
                            .padding(.vertical, 2)
                            .accessibilityElement(children: .combine)
                            .accessibilityIdentifier("due-\(key)")
                            .warmRow()
                        }
                    }
                    Button {
                        router.reviewFinished = false
                        nav.push(.reviewSession(due))
                    } label: {
                        Text(due.count == 1 ? "Review it now" : "Review all \(due.count)")
                            .frame(maxWidth: .infinity)
                    }
                    .buttonStyle(.primaryAction)
                    .listRowBackground(Color.clear)
                    .listRowInsets(EdgeInsets(top: 12, leading: 0, bottom: 4, trailing: 0))
                    .accessibilityIdentifier("review-start")
                } header: {
                    SectionHeading(
                        title: "\(StatusText.plural(due.count, "line", "lines")) due",
                        subtitle: "The lines you are due to review, most overdue first.")
                }
            }
            if !puzzlesFirst { ReviewPuzzlesSection(due: puzzles) }
            if !store.repertoireSlugs().isEmpty {
                repertoireSection
            }
            upcomingSection(now: now)
            if !spots.isEmpty {
                Section {
                    ForEach(spots, id: \.id) { TroubleSpotRow(spot: $0).warmRow() }
                } header: {
                    SectionHeading(
                        title: "Trouble spots",
                        subtitle:
                            "Moves you've missed. Practise each from a few moves earlier; two clean runs clear it."
                    )
                }
            }
        }
        .warmList()
        .navigationTitle("Review")
        .profileToolbar()
        .onAppear { clock.refresh() }
        // Lines falling due again start a new review, so "Review done" no longer applies.
        .onChange(of: due) { _, keys in if !keys.isEmpty { router.reviewFinished = false } }
    }

    // No line is due. "Nothing due right now" only when no puzzle is either.
    @ViewBuilder private func emptyState(puzzles: Int) -> some View {
        let finished = router.reviewFinished
        Section {
            HStack(alignment: .top, spacing: 16) {
                Rectangle().fill(Color.ch(.primary)).frame(width: 2)
                VStack(alignment: .leading, spacing: 10) {
                    Image(systemName: "calendar.badge.checkmark")
                        .font(.system(size: 30))
                        .foregroundStyle(Color.ch(.primary))
                        .accessibilityHidden(true)
                    Text(
                        puzzles == 0
                            ? finished ? "Review done" : "Nothing due right now"
                            : finished ? "Lines done" : "No lines due"
                    )
                    .font(.display(34, relativeTo: .largeTitle, weight: .medium))
                    .accessibilityAddTraits(.isHeader)
                    .accessibilityIdentifier("review-empty-title")
                    Text(
                        finished
                            ? "Nice work. Each line is rescheduled based on how well you knew it."
                                + (puzzles > 0 ? " Next, the puzzles you missed." : "")
                            : store.state.lines.isEmpty
                                ? "Learn a line and drill it once. It will come back here when it's time to review."
                                : "Lines come back here when they're due. Learn something new in the meantime."
                    )
                    .font(.ui(16))
                    .foregroundStyle(Color.ch(.mutedForeground))
                    .fixedSize(horizontal: false, vertical: true)
                    Button("Browse openings") { router.tab = .openings }
                        .buttonStyle(.primaryAction)
                        .padding(.top, 6)
                }
            }
            .fixedSize(horizontal: false, vertical: true)
            .padding(.vertical, 8)
            .listRowBackground(Color.clear)
            .listRowInsets(EdgeInsets(top: 8, leading: 4, bottom: 8, trailing: 4))
        }
    }

    // The repertoire drill: rounds over the starred openings' lines, the opponent picking.
    private var repertoireSection: some View {
        Section {
            Button {
                nav.push(.repertoireDrill)
            } label: {
                HStack(spacing: 12) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Drill my repertoire")
                            .font(.display(20, relativeTo: .title3, weight: .medium))
                            .foregroundStyle(Color.ch(.foreground))
                        Text("Your opponent picks one of your lines.")
                            .font(.ui(14, relativeTo: .subheadline))
                            .foregroundStyle(Color.ch(.mutedForeground))
                    }
                    Spacer(minLength: 8)
                    Image(systemName: "chevron.right")
                        .font(.system(size: 14, weight: .semibold))
                        .foregroundStyle(Color.ch(.faintForeground))
                        .accessibilityHidden(true)
                }
                .padding(.vertical, 2)
                .frame(minHeight: 44)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityIdentifier("review-repertoire")
            .warmRow()
        }
    }

    // The next five lines to come back, soonest first, with when.
    @ViewBuilder private func upcomingSection(now: Date) -> some View {
        let upcoming: [(key: String, due: Date)] = store.state.lines.compactMap { key, p in
            guard ContentStore.shared.line(forKey: key) != nil,
                case .scheduled(let due, _) = ProgressRules.statusOf(p, now: now)
            else { return nil }
            return (key, due)
        }
        .sorted { $0.due < $1.due }
        .prefix(5)
        .map { $0 }
        if !upcoming.isEmpty {
            Section {
                ForEach(upcoming, id: \.key) { item in
                    if let (o, l) = ContentStore.shared.line(forKey: item.key) {
                        HStack(alignment: .firstTextBaseline, spacing: 12) {
                            Text("\(o.name): \(l.name)")
                                .font(.ui(15, relativeTo: .subheadline))
                                .foregroundStyle(Color.ch(.foreground))
                            Spacer(minLength: 8)
                            Text(StatusText.inTime(item.due, now: now))
                                .font(.ui(15, relativeTo: .subheadline).monospacedDigit())
                                .foregroundStyle(Color.ch(.mutedForeground))
                        }
                        .accessibilityElement(children: .combine)
                        .warmRow()
                    }
                }
            } header: {
                SectionHeading(title: "Coming up")
            }
        }
    }
}

// A review in progress: each line of the frozen queue in turn, through the drill.
struct ReviewSessionView: View {
    let queue: [String]
    @Environment(Navigator.self) private var nav
    @State private var index = 0

    var body: some View {
        let items = queue.compactMap { ContentStore.shared.line(forKey: $0) }
        if index < items.count {
            let (o, l) = items[index]
            let last = index == items.count - 1
            DrillScreen(
                opening: o, line: l,
                next: DrillAction(label: last ? "Finish review" : "Next line") {
                    if last {
                        AppRouter.shared.reviewFinished = true
                        nav.popToRoot()
                    } else {
                        index += 1
                    }
                },
                subtitle: "Line \(index + 1) of \(items.count), from the \(o.name)"
            )
            .id(lineKey(o.slug, l.id))
        }
    }
}
