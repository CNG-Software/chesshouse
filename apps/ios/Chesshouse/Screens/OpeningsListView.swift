// The Openings tab (the site's /openings with its welcome-back strip): where the learner left
// off, their starred repertoire in three slots, then every opening shelved the way a repertoire
// is built: for White, against 1.e4, against 1.d4. Search matches opening and line names; the
// filter menu narrows by side, level and stars.
import SwiftUI

enum SideFilter: String, CaseIterable, Identifiable {
    case all, white, black
    var id: Self { self }
    var title: String {
        switch self {
        case .all: "Both sides"
        case .white: "White"
        case .black: "Black"
        }
    }
}

enum LevelFilter: String, CaseIterable, Identifiable {
    case all, beginner, intermediate
    var id: Self { self }
    var title: String {
        switch self {
        case .all: "Every level"
        case .beginner: "Beginner"
        case .intermediate: "Intermediate"
        }
    }
}

struct Shelf: Identifiable {
    let id: String
    let title: String
    let slot: String  // the repertoire panel's name for it
    let blurb: String
    let items: [Opening]

    // The three shelves, in reading order (the web's shelves()).
    @MainActor static var all: [Shelf] {
        let list = ContentStore.shared.openings
        return [
            Shelf(
                id: "white", title: "Openings for White", slot: "For White",
                blurb: "Pick one to open with.", items: list.filter { $0.side == .white }),
            Shelf(
                id: "e4", title: "Against 1.e4", slot: "Against 1.e4",
                blurb: "Pick one to answer 1.e4.",
                items: list.filter { $0.side == .black && $0.against == .e4 }),
            Shelf(
                id: "d4", title: "Against 1.d4", slot: "Against 1.d4",
                blurb: "Pick one to answer 1.d4.",
                items: list.filter { $0.side == .black && $0.against != .e4 }),
        ]
    }
}

struct OpeningsListView: View {
    private let store = ProgressStore.shared
    private let shelves = Shelf.all
    @State private var query = ""
    @State private var side = SideFilter.all
    @State private var level = LevelFilter.all
    @State private var mine = false

    private var filtered: Bool { side != .all || level != .all || mine || !trimmed.isEmpty }
    private var trimmed: String { query.trimmingCharacters(in: .whitespaces) }

    var body: some View {
        let starred = Set(store.repertoireSlugs())
        let all = shelves.flatMap(\.items)
        let matches = all.filter { ok($0, starred) }
        List {
            if !filtered {
                WelcomeBackSection()
                RepertoireSection(shelves: shelves, starred: starred)
            }
            if filtered {
                Section {
                    HStack {
                        Text("Showing \(matches.count) of \(all.count) openings.")
                            .foregroundStyle(Color.ch(.mutedForeground))
                        Spacer()
                        Button("Clear filters") { clear() }
                            .buttonStyle(.borderless)
                            .foregroundStyle(Color.ch(.primary))
                    }
                    .font(.ui(15, relativeTo: .subheadline))
                    .frame(minHeight: 44)
                    .listRowBackground(Color.clear)
                    .listRowInsets(EdgeInsets(top: 0, leading: 4, bottom: 0, trailing: 4))
                }
            }
            ForEach(shelves.filter { side == .all || ($0.id == "white") == (side == .white) }) {
                shelf in
                let items = shelf.items.filter { ok($0, starred) }
                // While searching, shelves without a match are left out.
                if !(items.isEmpty && !trimmed.isEmpty) {
                    Section {
                        if items.isEmpty {
                            Text(
                                mine
                                    ? "You haven't starred an opening here yet."
                                    : "No \(level.rawValue) openings here yet."
                            )
                            .font(.ui(15, relativeTo: .subheadline))
                            .foregroundStyle(Color.ch(.mutedForeground))
                            .warmRow()
                        }
                        ForEach(items) { o in
                            OpeningRow(opening: o).warmRow()
                        }
                    } header: {
                        SectionHeading(title: shelf.title, subtitle: shelf.blurb)
                    }
                }
            }
            if !trimmed.isEmpty && matches.isEmpty {
                Section {
                    VStack(alignment: .leading, spacing: 10) {
                        Text("No opening or line matches “\(trimmed)”.")
                            .foregroundStyle(Color.ch(.mutedForeground))
                        Button("Clear search") { query = "" }
                            .buttonStyle(.borderless)
                            .foregroundStyle(Color.ch(.primary))
                    }
                    .font(.ui(16))
                    .listRowBackground(Color.clear)
                }
            }
        }
        .warmList()
        .navigationTitle("Openings")
        .searchable(text: $query, prompt: "Find an opening or line")
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) { filterMenu }
        }
    }

    private var filterMenu: some View {
        Menu {
            Picker("Play as", selection: $side) {
                ForEach(SideFilter.allCases) { Text($0.title).tag($0) }
            }
            Picker("Level", selection: $level) {
                ForEach(LevelFilter.allCases) { Text($0.title).tag($0) }
            }
            Toggle(isOn: $mine) { Label("My repertoire", systemImage: "star") }
            if side != .all || level != .all || mine {
                Button("Clear filters", systemImage: "xmark") { clear() }
            }
        } label: {
            Label(
                "Filter",
                systemImage: side != .all || level != .all || mine
                    ? "line.3.horizontal.decrease.circle.fill"
                    : "line.3.horizontal.decrease.circle")
        }
        .accessibilityLabel("Filter openings")
    }

    private func clear() {
        side = .all
        level = .all
        mine = false
        query = ""
    }

    private func ok(_ o: Opening, _ starred: Set<String>) -> Bool {
        (side == .all || o.side.rawValue == side.rawValue)
            && (level == .all || o.level.rawValue == level.rawValue)
            && (!mine || starred.contains(o.slug))
            && queryOk(o)
    }

    // Case- and accent-insensitive, so "grunfeld" finds the Grünfeld and "reti" the Réti.
    private func queryOk(_ o: Opening) -> Bool {
        guard !trimmed.isEmpty else { return true }
        let names = [o.name] + o.lines.flatMap { [$0.name, $0.catalogName] }
        return names.contains {
            $0.range(of: trimmed, options: [.caseInsensitive, .diacriticInsensitive]) != nil
        }
    }
}

// One opening: its key position, name, the moves that reach it, and how far along the learner
// is. The row opens the opening; the star adds it to the repertoire.
struct OpeningRow: View {
    let opening: Opening
    private let store = ProgressStore.shared

    var body: some View {
        let _ = Clock.shared.now  // due counts follow the clock
        let key = KeyPosition(opening)
        let progress = OpeningProgress(opening, store)
        NavigationLink(value: Route.opening(opening.slug)) {
            HStack(alignment: .center, spacing: 14) {
                MiniBoard(fen: key.fen, orientation: opening.side, arrow: key.arrow)
                    .frame(width: 76, height: 76)
                    .overlay(
                        RoundedRectangle(cornerRadius: 3).stroke(Color.ch(.border), lineWidth: 1))
                VStack(alignment: .leading, spacing: 3) {
                    Text(opening.name)
                        .font(.display(22, relativeTo: .title3, weight: .medium))
                        .foregroundStyle(Color.ch(.foreground))
                        .fixedSize(horizontal: false, vertical: true)
                    MoveLine(sans: key.sans, size: 14, relativeTo: .footnote)
                        .font(.ui(14, relativeTo: .footnote))
                        .foregroundStyle(Color.ch(.mutedForeground))
                        .lineLimit(2)
                    Text(StatusText.lineCount(opening))
                        .font(.ui(13, relativeTo: .caption))
                        .foregroundStyle(Color.ch(.mutedForeground))
                    Text(progress.label)
                        .font(
                            .ui(
                                13, relativeTo: .caption,
                                weight: progress.due > 0 ? .medium : .regular)
                        )
                        .foregroundStyle(
                            progress.due > 0 ? Color.ch(.primary) : Color.ch(.mutedForeground))
                }
                Spacer(minLength: 0)
                StarButton(opening: opening)
            }
            .padding(.vertical, 6)
        }
        .accessibilityIdentifier("opening-\(opening.slug)")
        .swipeActions(edge: .trailing) {
            let on = store.inRepertoire(opening.slug)
            Button(
                on ? "Remove from my repertoire" : "Add to my repertoire",
                systemImage: on ? "star.slash" : "star"
            ) {
                store.toggleRepertoire(opening.slug)
            }
            .tint(Color.ch(.primary))
        }
    }
}

// For returning learners: what's due and where they left off (the site's welcome-back strip).
private struct WelcomeBackSection: View {
    private let store = ProgressStore.shared

    var body: some View {
        let _ = Clock.shared.now  // due counts follow the clock
        let due = store.dueKeys().filter { ContentStore.shared.line(forKey: $0) != nil }.count
        let last = store.state.lastOpened.flatMap { ContentStore.shared.opening($0.slug) }
        if due > 0 || last != nil {
            Section {
                if due > 0 {
                    Button {
                        AppRouter.shared.tab = .review
                    } label: {
                        HStack(spacing: 12) {
                            Image(systemName: "calendar.badge.checkmark")
                                .font(.system(size: 22))
                                .foregroundStyle(Color.ch(.primary))
                                .frame(width: 32)
                            VStack(alignment: .leading, spacing: 2) {
                                Text(
                                    "\(StatusText.plural(due, "line is", "lines are")) due for review."
                                )
                                .font(.prose(19, relativeTo: .body))
                                .foregroundStyle(Color.ch(.foreground))
                                Text("Review \(StatusText.plural(due, "line", "lines"))")
                                    .font(.ui(15, relativeTo: .subheadline, weight: .medium))
                                    .foregroundStyle(Color.ch(.primary))
                            }
                            Spacer(minLength: 0)
                        }
                        .frame(minHeight: 44)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .warmRow()
                }
                if let last {
                    let key = KeyPosition(last)
                    NavigationLink(value: Route.opening(last.slug)) {
                        HStack(spacing: 12) {
                            MiniBoard(fen: key.fen, orientation: last.side, arrow: key.arrow)
                                .frame(width: 44, height: 44)
                            VStack(alignment: .leading, spacing: 1) {
                                Text("Continue")
                                    .font(.ui(13, relativeTo: .caption))
                                    .foregroundStyle(Color.ch(.mutedForeground))
                                Text(last.name)
                                    .font(.display(21, relativeTo: .title3, weight: .medium))
                                    .foregroundStyle(Color.ch(.foreground))
                            }
                        }
                        .padding(.vertical, 2)
                    }
                    .accessibilityLabel("Continue the \(last.name)")
                    .warmRow()
                }
            } header: {
                SectionHeading(title: "Welcome back")
            }
        }
    }
}

// The learner's repertoire: three slots holding the openings they starred. One per slot is a
// complete repertoire; that's a gentle goal, so a slot can hold several.
private struct RepertoireSection: View {
    let shelves: [Shelf]
    let starred: Set<String>
    private let store = ProgressStore.shared

    var body: some View {
        let _ = Clock.shared.now  // due counts follow the clock
        if starred.isEmpty {
            Section {
                Text(
                    "Star openings to build your repertoire. You'll find them here, and on any device once you sign in."
                )
                .font(.ui(15, relativeTo: .subheadline))
                .foregroundStyle(Color.ch(.mutedForeground))
                .listRowBackground(Color.clear)
                .listRowInsets(EdgeInsets(top: 4, leading: 4, bottom: 4, trailing: 4))
            } header: {
                SectionHeading(title: "Your repertoire")
            }
        } else {
            let slots = shelves.map { s in (s, s.items.filter { starred.contains($0.slug) }) }
            let filled = slots.filter { !$0.1.isEmpty }.count
            Section {
                ForEach(slots, id: \.0.id) { shelf, picked in
                    if picked.isEmpty {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(shelf.slot)
                                .font(.ui(13, relativeTo: .caption))
                                .foregroundStyle(Color.ch(.mutedForeground))
                            Text("Star an opening below to add it.")
                                .font(.ui(15, relativeTo: .subheadline))
                                .foregroundStyle(Color.ch(.faintForeground))
                        }
                        .padding(.vertical, 2)
                        .warmRow()
                    }
                    ForEach(picked) { o in
                        let due = OpeningProgress(o, store).due
                        NavigationLink(value: Route.opening(o.slug)) {
                            HStack(alignment: .firstTextBaseline) {
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(shelf.slot)
                                        .font(.ui(13, relativeTo: .caption))
                                        .foregroundStyle(Color.ch(.mutedForeground))
                                    Text(o.name)
                                        .font(.display(20, relativeTo: .title3, weight: .medium))
                                        .foregroundStyle(Color.ch(.foreground))
                                }
                                Spacer()
                                if due > 0 {
                                    Text("\(due) due")
                                        .font(.ui(14, relativeTo: .subheadline, weight: .medium))
                                        .foregroundStyle(Color.ch(.primary))
                                }
                            }
                            .padding(.vertical, 2)
                        }
                        .warmRow()
                    }
                }
            } header: {
                SectionHeading(
                    title: "Your repertoire",
                    subtitle: filled == slots.count
                        ? "Your repertoire is complete." : "\(filled) of \(slots.count) filled")
            }
        }
    }
}
