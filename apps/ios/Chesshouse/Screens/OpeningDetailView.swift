// One opening (the site's /openings/[slug]): what it is, the key position, the ideas behind it,
// its lines and sidelines with Learn and Drill, its puzzles, and any trouble spots in it.
import SwiftUI

struct OpeningDetailView: View {
    let opening: Opening
    private let store = ProgressStore.shared
    @Environment(\.colorScheme) private var colorScheme

    var body: some View {
        let key = KeyPosition(opening)
        let mains = opening.lines.filter { $0.kind != .sideline }
        let sides = opening.lines.filter { $0.kind == .sideline }
        let spots = store.troubleSpots().filter { $0.key.hasPrefix(opening.slug + "/") }
        List {
            Section {
                VStack(alignment: .leading, spacing: 10) {
                    Text("\(opening.role), \(opening.level.rawValue) level")
                        .font(.ui(15, relativeTo: .subheadline))
                        .foregroundStyle(Color.ch(.mutedForeground))
                    Text(opening.name)
                        .font(.display(40, relativeTo: .largeTitle, weight: .medium))
                        .foregroundStyle(Color.ch(.foreground))
                        .fixedSize(horizontal: false, vertical: true)
                        .accessibilityAddTraits(.isHeader)
                    MoveLine(sans: key.sans, size: 17, relativeTo: .body)
                        .font(.ui(17))
                        .foregroundStyle(Color.ch(.mutedForeground))
                    MiniBoard(fen: key.fen, orientation: opening.side, arrow: key.arrow)
                        .frame(maxWidth: 300)
                        .shadow(color: BoardColors.shadow(colorScheme), radius: 18, y: 12)
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 12)
                        .accessibilityElement()
                        .accessibilityLabel("\(opening.name): the key position")
                    Text(opening.summary)
                        .prose(20)
                        .foregroundStyle(Color.ch(.foreground).opacity(0.9))
                }
                .listRowBackground(Color.clear)
                .listRowInsets(EdgeInsets(top: 4, leading: 4, bottom: 8, trailing: 4))
            }

            Section {
                ForEach(opening.ideas, id: \.self) { idea in
                    HStack(alignment: .top, spacing: 12) {
                        Rectangle().fill(Color.ch(.primary).opacity(0.6)).frame(width: 2)
                        Text(idea).prose(18).foregroundStyle(Color.ch(.foreground).opacity(0.9))
                    }
                    .padding(.vertical, 4)
                    .warmRow()
                }
            } header: {
                SectionHeading(title: "The ideas behind it")
            }

            Section {
                ForEach(mains) { LessonLineRow(opening: opening, line: $0).warmRow() }
            } header: {
                SectionHeading(
                    title: mains.count == 1 ? "1 line to learn" : "\(mains.count) lines to learn")
            }

            if !sides.isEmpty {
                Section {
                    ForEach(sides) { LessonLineRow(opening: opening, line: $0).warmRow() }
                } header: {
                    SectionHeading(
                        title: "If your opponent leaves the book",
                        subtitle: "Short lines for the most common early surprises.")
                }
            }

            OpeningPuzzlesSection(opening: opening)

            if !spots.isEmpty {
                Section {
                    ForEach(spots, id: \.id) { TroubleSpotRow(spot: $0).warmRow() }
                } header: {
                    SectionHeading(
                        title: "Trouble spots",
                        subtitle:
                            "Moves you've missed in this opening. Two clean runs clear each one.")
                }
            }
        }
        .warmList()
        .navigationTitle(opening.name)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                let on = store.inRepertoire(opening.slug)
                Button {
                    store.toggleRepertoire(opening.slug)
                    Haptics.play(.move)
                } label: {
                    Label(
                        on ? "Remove from my repertoire" : "Add to my repertoire",
                        systemImage: on ? "star.fill" : "star")
                }
                .accessibilityIdentifier("star-toolbar")
            }
        }
    }
}

// A line in the opening: its name and status, the catalog name, the moves, Learn and Drill.
struct LessonLineRow: View {
    let opening: Opening
    let line: Line
    private let store = ProgressStore.shared
    @Environment(Navigator.self) private var nav

    var body: some View {
        let now = Clock.shared.now  // statuses follow the clock
        let key = lineKey(opening.slug, line.id)
        let p = store.state.lines[key]
        let status = store.status(key)
        let learned = p?.learnedAt != nil
        let trouble = p?.trouble?.spots.count ?? 0
        VStack(alignment: .leading, spacing: 8) {
            VStack(alignment: .leading, spacing: 3) {
                Text(line.name)
                    .font(.display(22, relativeTo: .title3, weight: .medium))
                    .foregroundStyle(Color.ch(.foreground))
                    .fixedSize(horizontal: false, vertical: true)
                HStack(spacing: 10) {
                    Text(statusText(status, learned: learned, now: now))
                        .font(
                            .ui(
                                14, relativeTo: .subheadline,
                                weight: isDue(status) ? .medium : .regular)
                        )
                        .foregroundStyle(
                            isDue(status) ? Color.ch(.primary) : Color.ch(.mutedForeground)
                        )
                        .accessibilityIdentifier("status-\(line.id)")
                    if trouble > 0 {
                        Text(trouble == 1 ? "1 trouble spot" : "\(trouble) trouble spots")
                            .font(.ui(14, relativeTo: .subheadline))
                            .foregroundStyle(Color.ch(.primary))
                    }
                }
                Text(line.catalogName)
                    .font(.ui(14, relativeTo: .subheadline))
                    .foregroundStyle(Color.ch(.mutedForeground))
                if line.kind == .sideline, line.branchPly >= 1, line.branchPly <= line.steps.count {
                    let san = line.steps[line.branchPly - 1].san
                    let number =
                        "\((line.branchPly + 1) / 2)\(line.branchPly % 2 == 1 ? "." : "...")"
                    FigurineText(size: 14, relativeTo: .subheadline) { f in
                        Text("Leaves the book at \(number)\(f.move(san))")
                    }
                    .font(.ui(14, relativeTo: .subheadline))
                    .foregroundStyle(Color.ch(.mutedForeground))
                    .accessibilityElement(children: .ignore)
                    .accessibilityLabel("Leaves the book at \(number)\(san)")
                }
            }
            MoveLine(sans: line.steps.map(\.san), size: 16, relativeTo: .callout)
                .font(.prose(16, relativeTo: .callout))
                .foregroundStyle(Color.ch(.foreground))
                .lineSpacing(3)
                .fixedSize(horizontal: false, vertical: true)
            HStack(spacing: 10) {
                Button(learned ? "Walk through again" : "Learn this line") {
                    nav.push(.learn(key))
                }
                .buttonStyle(ActionStyle(prominent: !learned))
                .accessibilityIdentifier("learn-\(line.id)")
                Button("Drill it\(opening.side == .black ? " as Black" : "")") {
                    nav.push(.drill(key))
                }
                .buttonStyle(ActionStyle(prominent: learned))
                .accessibilityIdentifier("drill-\(line.id)")
            }
            .padding(.top, 2)
        }
        .padding(.vertical, 8)
    }

    private func isDue(_ s: LineStatus) -> Bool {
        if case .due = s { return true }
        return false
    }

    private func statusText(_ s: LineStatus, learned: Bool, now: Date) -> String {
        if case .new = s { return learned ? "Learned, not drilled yet" : "New" }
        return StatusText.label(s, now: now)
    }
}

// The primary or secondary action, compact for list rows (still 44pt tall). Its own style so a
// row with two buttons keeps two separate tap targets.
struct ActionStyle: ButtonStyle {
    let prominent: Bool
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.ui(15, relativeTo: .subheadline, weight: .semibold))
            .foregroundStyle(prominent ? Color.ch(.primaryForeground) : Color.ch(.foreground))
            .padding(.horizontal, 16)
            .frame(minHeight: 44)
            .background(prominent ? Color.ch(.primary) : Color.ch(.muted), in: Capsule())
            .opacity(configuration.isPressed ? 0.8 : 1)
            .scaleEffect(configuration.isPressed && !reduceMotion ? 0.97 : 1)
            .contentShape(Capsule())
    }
}

extension TroubleSpot {
    var id: String { "\(key):\(ply)" }
}

// A move the learner keeps missing, with a short practice run that starts a few moves before it.
struct TroubleSpotRow: View {
    let spot: TroubleSpot
    var showLine = true
    @Environment(Navigator.self) private var nav

    var body: some View {
        let names = ContentStore.shared.line(forKey: spot.key)
        let number = Figurine.number(index: spot.ply)
        let where_ = names.map { "\($0.0.name): \($0.1.name)" } ?? ""
        HStack(spacing: 12) {
            VStack(alignment: .leading, spacing: 2) {
                FigurineText(size: 19, relativeTo: .body) { f in
                    Text(
                        "\(Text(verbatim: number))\(f.move(spot.mark.san)) \(Text(verbatim: spot.mark.misses == 1 ? "missed once" : "missed \(spot.mark.misses) times").foregroundStyle(Color.ch(.mutedForeground)))"
                    )
                }
                .font(.prose(19, relativeTo: .body))
                .foregroundStyle(Color.ch(.foreground))
                if showLine {
                    Text(where_)
                        .font(.ui(14, relativeTo: .subheadline))
                        .foregroundStyle(Color.ch(.mutedForeground))
                }
            }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(
                "\(number)\(spot.mark.san), missed \(spot.mark.misses == 1 ? "once" : "\(spot.mark.misses) times"), \(where_)"
            )
            Spacer(minLength: 0)
            Button("Practise") { nav.push(.practice(spot.key, ply: spot.ply)) }
                .buttonStyle(ActionStyle(prominent: false))
                .accessibilityLabel("Practise \(number)\(spot.mark.san), \(where_)")
        }
        .padding(.vertical, 4)
    }
}
