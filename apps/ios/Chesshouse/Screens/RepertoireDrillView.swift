// The repertoire drill (the site's components/review/repertoire-drill.tsx): rounds over the
// starred openings' lines, the opponent picking which (due and shaky lines more often,
// RepertoireDrill.pickLine). The drill is blind: the line is named only in the result, and a
// move that continues another starred line of the same side switches to it.
import SwiftUI

struct RepertoireDrillView: View {
    private let store = ProgressStore.shared
    @Bindable private var router = AppRouter.shared
    @Environment(Navigator.self) private var nav
    @State private var round: (n: Int, key: String)?
    @State private var run = 0  // "Drill again" replays the round's line from the start

    var body: some View {
        let cands = RepertoireDrill.targets(
            ContentStore.shared.openings, starred: Set(store.repertoireSlugs()))
        let current = round.flatMap { r in cands.first { $0.key == r.key } }
        Group {
            if cands.isEmpty {
                emptyState
            } else if let round, let current,
                let opening = ContentStore.shared.opening(current.slug)
            {
                DrillView(
                    opening: opening, line: current.line, practice: nil,
                    next: DrillAction(label: "Next round") {
                        nextRound(cands, avoid: current.key)
                    },
                    back: DrillAction(label: "Back to Review") { nav.popToRoot() },
                    practiceBack: DrillAction(label: "Back to Review") { nav.popToRoot() },
                    onRetry: { run += 1 },
                    onWholeLine: {},
                    alternatives: cands.filter { $0.side == current.side }
                )
                .id("\(round.n)-\(run)")
            } else {
                Color.ch(.background)
                    .onAppear { nextRound(cands, avoid: nil) }
            }
        }
        .navigationTitle("Drill my repertoire")
        .navigationBarTitleDisplayMode(.inline)
        // A focused flow, like the other drills: no tab bar over the result's actions.
        .toolbar(.hidden, for: .tabBar)
        .toolbar {
            ToolbarItem(placement: .principal) {
                VStack(spacing: 0) {
                    Text("Drill my repertoire")
                        .font(.display(18, relativeTo: .headline, weight: .semibold))
                        .lineLimit(1)
                    if let round, let current {
                        Text("Round \(round.n), as \(current.side == .white ? "White" : "Black")")
                            .font(.ui(12, relativeTo: .caption))
                            .foregroundStyle(Color.ch(.mutedForeground))
                            .lineLimit(1)
                    }
                }
                .accessibilityElement(children: .combine)
            }
        }
    }

    private func nextRound(_ cands: [DrillTarget], avoid: String?) {
        guard let pick = store.pickRepertoireLine(cands, avoid: avoid) else {
            round = nil
            return
        }
        round = (n: (round?.n ?? 0) + 1, key: pick.key)
        run = 0
    }

    private var emptyState: some View {
        ScrollView {
            HStack(alignment: .top, spacing: 16) {
                Rectangle().fill(Color.ch(.primary)).frame(width: 2)
                VStack(alignment: .leading, spacing: 10) {
                    Image(systemName: "star")
                        .font(.system(size: 30))
                        .foregroundStyle(Color.ch(.primary))
                        .accessibilityHidden(true)
                    Text("No openings starred yet")
                        .font(.display(34, relativeTo: .largeTitle, weight: .medium))
                        .accessibilityAddTraits(.isHeader)
                    Text(
                        "Star the openings you play. This drill mixes their lines and lets your opponent's moves decide which one you get."
                    )
                    .font(.ui(16))
                    .foregroundStyle(Color.ch(.mutedForeground))
                    .fixedSize(horizontal: false, vertical: true)
                    Button("Browse openings") {
                        router.review.popToRoot()
                        router.tab = .openings
                    }
                    .buttonStyle(.primaryAction)
                    .padding(.top, 6)
                }
            }
            .fixedSize(horizontal: false, vertical: true)
            .padding(20)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .background(Color.ch(.background))
    }
}
