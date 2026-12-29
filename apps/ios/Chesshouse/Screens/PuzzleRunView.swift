// Plays puzzles one after another, then says how it went (the site's puzzle-run.tsx,
// opening-puzzles.tsx and review-puzzles.tsx): one opening's, ten mixed from the starred
// openings, or the missed ones that are back. The list is fixed when the screen opens, so solving
// one doesn't reshuffle what's left; while there is nothing to play it stays open, since synced
// progress may still arrive. Also the ways in: the opening page's and Review's sections.
import SwiftUI

// The puzzles that can be played, by opening in content order.
@MainActor enum PuzzleSets {
    static let all: [PuzzleSet] = ContentStore.shared.openings
        .map { PuzzleIndex.shared.set($0.slug) }
        .filter { !$0.ids.isEmpty }

    static func starred(_ store: ProgressStore) -> [PuzzleSet] {
        all.filter { store.inRepertoire($0.slug) }
    }
    static func due(_ store: ProgressStore) -> [PuzzleRef] {
        PuzzleIndex.shared.existing(store.duePuzzles())
    }
    static func mix(_ store: ProgressStore) -> [PuzzleRef] {
        store.pickPuzzles(starred(store), size: ProgressRules.puzzleMix)
    }
}

enum PuzzleSource: Hashable {
    case opening(String)  // slug
    case mixed
    case due
}

struct PuzzleRunView: View {
    let source: PuzzleSource

    private struct Run {
        let n: Int
        let puzzles: [Puzzle]
        let failed: Bool  // there was something to play, but the file didn't load
    }

    private let store = ProgressStore.shared
    @Environment(Navigator.self) private var nav
    @State private var run: Run?
    @State private var index = 0
    @State private var clean = 0

    private var opening: Opening? {
        if case .opening(let slug) = source { return ContentStore.shared.opening(slug) }
        return nil
    }
    private var title: String {
        switch source {
        case .opening: "Puzzles"
        case .mixed: "Mixed puzzles"
        case .due: "Puzzles to try again"
        }
    }

    var body: some View {
        let _ = Clock.shared.now  // one may fall due while there's nothing to play
        let waiting = run == nil ? picked() : []
        Group {
            if let run {
                if index < run.puzzles.count {
                    let puzzle = run.puzzles[index]
                    PuzzleView(
                        puzzle: puzzle,
                        openingName: opening == nil
                            ? ContentStore.shared.opening(puzzle.slug)?.name : nil,
                        next: DrillAction(
                            label: index == run.puzzles.count - 1 ? "Finish" : "Next puzzle"
                        ) { index += 1 },
                        onSolved: { if $0 { clean += 1 } }
                    )
                    .id("\(run.n)-\(puzzle.id)")
                } else {
                    end(run)
                }
            } else if waiting.isEmpty {
                end(nil)
            } else {
                Color.ch(.background)
            }
        }
        .task(id: waiting) { if !waiting.isEmpty { await start(waiting) } }
        .navigationTitle(title)
        .navigationBarTitleDisplayMode(.inline)
        // A focused flow, like the drills: no tab bar over the actions.
        .toolbar(.hidden, for: .tabBar)
        .toolbar {
            ToolbarItem(placement: .principal) {
                VStack(spacing: 0) {
                    Text(title)
                        .font(.display(18, relativeTo: .headline, weight: .semibold))
                        .lineLimit(1)
                    if let run, index < run.puzzles.count {
                        Text(
                            "Puzzle \(index + 1) of \(run.puzzles.count), \(run.puzzles[index].level.rawValue)"
                        )
                        .font(.ui(12, relativeTo: .caption).monospacedDigit())
                        .foregroundStyle(Color.ch(.mutedForeground))
                        .lineLimit(1)
                    }
                }
                .accessibilityElement(children: .combine)
                .accessibilityIdentifier("puzzle-heading")
            }
        }
    }

    // MARK: - The list

    private func picked() -> [PuzzleRef] {
        switch source {
        case .opening(let slug): store.pickPuzzles([PuzzleIndex.shared.set(slug)], size: nil)
        case .mixed: PuzzleSets.mix(store)
        case .due: PuzzleSets.due(store)
        }
    }

    private func start(_ refs: [PuzzleRef]) async {
        let puzzles = refs.isEmpty ? [] : await PuzzleLibrary.shared.puzzles(refs)
        guard !Task.isCancelled else { return }
        index = 0
        clean = 0
        run = Run(
            n: (run?.n ?? -1) + 1, puzzles: puzzles, failed: !refs.isEmpty && puzzles.isEmpty)
    }

    private func again(_ refs: [PuzzleRef]) { Task { await start(refs) } }

    // MARK: - The end, or why there's nothing to play

    @ViewBuilder private func end(_ run: Run?) -> some View {
        let now = Clock.shared.now
        let puzzles = run?.puzzles ?? []
        let played = !puzzles.isEmpty
        let done = PuzzleText.runTitle(clean: clean, total: puzzles.count)
        if run?.failed == true {
            PuzzleNotice(title: "Couldn't load the puzzles", lines: []) { backButton }
        } else if let opening {
            let ids = PuzzleIndex.shared.set(opening.slug).ids
            let counts = ProgressRules.puzzleCounts(store.state, ids, now: now)
            let allSolved = counts.solved == counts.total
            let every = "You've solved every puzzle from the \(opening.name)."
            PuzzleNotice(
                title: played
                    ? done : allSolved ? "All \(counts.total) solved" : "Nothing to play right now",
                lines: [
                    allSolved
                        ? every
                        : played
                            ? nil
                            : "You've tried every puzzle from the \(opening.name) and solved \(counts.solved) of \(counts.total).",
                    PuzzleText.returning(store.state, ids, now: now),
                ]
            ) {
                backButton
                if allSolved || !played {
                    Button("Play them all again") {
                        again(ids.map { PuzzleRef(id: $0, slug: opening.slug) })
                    }
                    .buttonStyle(.secondaryAction)
                    .accessibilityIdentifier("puzzle-all-again")
                }
            }
        } else if played {
            PuzzleNotice(
                title: done,
                lines: [
                    PuzzleText.returning(store.state, puzzles.map(\.id), now: now)
                ]
            ) {
                backButton
                if source == .mixed, !PuzzleSets.mix(store).isEmpty {
                    Button("More puzzles") { again(PuzzleSets.mix(store)) }
                        .buttonStyle(.secondaryAction)
                        .accessibilityIdentifier("puzzle-more")
                }
            }
        } else {
            let starred = PuzzleSets.starred(store)
            let sets = source == .due ? PuzzleSets.all : starred
            let noStars = source == .mixed && starred.isEmpty
            PuzzleNotice(
                title: noStars ? "No openings starred yet" : "Nothing to play right now",
                lines: [
                    source == .due
                        ? "Puzzles you miss come back here the next day."
                        : noStars
                            ? "Star an opening you play, and its puzzles are mixed here."
                            : "You've tried every puzzle from your starred openings.",
                    PuzzleText.returning(store.state, sets.flatMap(\.ids), now: now),
                ]
            ) {
                if noStars {
                    Button("Browse openings") {
                        nav.popToRoot()
                        AppRouter.shared.tab = .openings
                    }
                    .buttonStyle(.primaryAction)
                } else {
                    backButton
                }
            }
        }
    }

    private var backButton: some View {
        Group {
            if let opening {
                Button("Back to the \(opening.name)") { nav.backToOpening(opening.slug) }
            } else {
                Button("Back to Review") { nav.popToRoot() }
            }
        }
        .buttonStyle(.primaryAction)
        .accessibilityIdentifier("puzzle-back")
    }
}

// A title beside the brass rule, a line or two, and the buttons.
private struct PuzzleNotice<Actions: View>: View {
    let title: String
    let lines: [String?]
    @ViewBuilder let actions: () -> Actions

    var body: some View {
        ScrollView {
            HStack(alignment: .top, spacing: 16) {
                Rectangle().fill(Color.ch(.primary)).frame(width: 2)
                VStack(alignment: .leading, spacing: 10) {
                    Text(title)
                        .font(.display(34, relativeTo: .largeTitle, weight: .medium))
                        .fixedSize(horizontal: false, vertical: true)
                        .accessibilityAddTraits(.isHeader)
                        .accessibilityIdentifier("puzzle-end-title")
                    ForEach(lines.compactMap { $0 }, id: \.self) { line in
                        Text(line)
                            .font(.ui(16))
                            .foregroundStyle(Color.ch(.mutedForeground))
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    ActionRow { actions() }.padding(.top, 6)
                }
            }
            .fixedSize(horizontal: false, vertical: true)
            .padding(20)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .background(Color.ch(.background))
        // The button that led here is gone, so VoiceOver hears where it is.
        .onAppear {
            Announce.say(([title + "."] + lines.compactMap { $0 }).joined(separator: " "))
        }
    }
}

// MARK: - Ways in

// An opening page's "Puzzles" section: how far the learner is, and the way in.
struct OpeningPuzzlesSection: View {
    let opening: Opening
    private let store = ProgressStore.shared
    @Environment(Navigator.self) private var nav

    var body: some View {
        let set = PuzzleIndex.shared.set(opening.slug)
        if !set.ids.isEmpty {
            let counts = ProgressRules.puzzleCounts(
                store.state, set.ids, now: Clock.shared.now)
            let left = counts.due + counts.total - counts.tried
            Section {
                VStack(alignment: .leading, spacing: 10) {
                    ActionRow {  // stacks when large text doesn't fit on one line
                        Text("\(counts.solved) of \(counts.total) solved")
                            .foregroundStyle(Color.ch(.foreground))
                            .accessibilityIdentifier("puzzles-solved")
                        if counts.due > 0 {
                            Text("\(counts.due) to try again")
                                .fontWeight(.medium)
                                .foregroundStyle(Color.ch(.primary))
                        }
                    }
                    .font(.ui(16).monospacedDigit())
                    Button(
                        counts.tried == 0
                            ? "Start puzzles" : left > 0 ? "Continue puzzles" : "Open puzzles"
                    ) {
                        nav.push(.puzzles(.opening(opening.slug)))
                    }
                    .buttonStyle(ActionStyle(prominent: left > 0))
                    .accessibilityIdentifier("puzzles-start")
                }
                .padding(.vertical, 8)
                .warmRow()
            } header: {
                SectionHeading(
                    title: "Puzzles",
                    subtitle:
                        "Find the best move as \(opening.side == .white ? "White" : "Black") in positions from real games, easier ones first."
                )
            }
        }
    }
}

// Review's "Puzzles" section: the missed ones that are back, and the mix.
struct ReviewPuzzlesSection: View {
    let due: Int
    private let store = ProgressStore.shared
    @Environment(Navigator.self) private var nav

    var body: some View {
        let _ = Clock.shared.now  // what's left to pick follows the clock
        if !PuzzleSets.all.isEmpty {
            let starred = !PuzzleSets.starred(store).isEmpty
            let mix = !PuzzleSets.mix(store).isEmpty
            Section {
                if due > 0 {
                    row("\(StatusText.plural(due, "puzzle", "puzzles")) to try again", .due)
                        .accessibilityIdentifier("review-puzzles-due")
                }
                if mix {
                    row("Mixed puzzles", .mixed).accessibilityIdentifier("review-puzzles-mixed")
                }
            } header: {
                SectionHeading(
                    title: "Puzzles",
                    subtitle: !starred
                        ? "Star an opening you play, and its puzzles are mixed here."
                        : !mix
                            ? "You've tried every puzzle from your starred openings."
                            : "Mixed puzzles come from your starred openings, \(ProgressRules.puzzleMix) at a time."
                )
            }
        }
    }

    private func row(_ title: String, _ source: PuzzleSource) -> some View {
        Button {
            nav.push(.puzzles(source))
        } label: {
            HStack(spacing: 12) {
                Text(title)
                    .font(.display(20, relativeTo: .title3, weight: .medium))
                    .foregroundStyle(Color.ch(.foreground))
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
        .warmRow()
    }
}
