// The filters over the games list: Result first, as one segmented row; then Colour, Time control
// and Opening as three matching menus in one row; then, when anything is set, the opening from
// "See all your games" and "Clear filters". Everything stays at least 44pt tall, and at large text
// sizes Result becomes a menu and the three menus stack.
import SwiftUI

struct GamesFilters: View {
    let lessonName: String?  // the opening of ours the list is limited to
    private let model = YourGamesModel.shared

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            ViewThatFits(in: .horizontal) {
                ResultSegments(selection: binding(\.result))
                FilterMenu(
                    name: "Result", value: model.query.result.label, active: false
                ) { options(\.result) { $0.label } }
            }
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 6) { menus }
                VStack(alignment: .leading, spacing: 8) { menus }
            }
            if model.query.filtered {
                ActionRow {
                    if let lessonName { lessonChip(lessonName) }
                    Button {
                        model.show(only: GamesQuery())
                    } label: {
                        Text("Clear filters")
                            .font(.ui(15, relativeTo: .subheadline, weight: .medium))
                            .foregroundStyle(Color.ch(.primary))
                            .frame(minHeight: 44)
                            .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityIdentifier("games-clear-filters")
                }
            }
        }
        .padding(.vertical, 4)
    }

    @ViewBuilder private var menus: some View {
        let q = model.query
        FilterMenu(
            name: "Colour", value: q.colour == .any ? nil : q.colour.label, active: q.colour != .any
        ) { options(\.colour) { $0.label } }
        FilterMenu(
            name: "Time control", value: q.time == .any ? nil : q.time.label, active: q.time != .any
        ) { options(\.time) { $0.label } }
        FilterMenu(name: "Opening", value: q.opening, active: q.opening != nil) {
            if OpeningNames.shared == nil { Text("Couldn't load the opening names.") }
            Picker("Opening", selection: binding(\.opening)) {
                Text("Any opening").tag(String?.none)
                ForEach(openingChoices(q.opening), id: \.name) { f in
                    Text(f.count.map { "\(f.name) (\(GamesWords.thousands($0)))" } ?? f.name)
                        .tag(String?.some(f.name))
                }
            }
        }
    }

    private func options<T: CaseIterable & Hashable & Identifiable>(
        _ key: WritableKeyPath<GamesQuery, T>, _ label: @escaping (T) -> String
    ) -> some View where T.AllCases: RandomAccessCollection {
        Picker("", selection: binding(key)) {
            ForEach(T.allCases) { Text(label($0)).tag($0) }
        }
    }

    // The families named so far, with the chosen one kept while its games are still being named.
    private func openingChoices(_ chosen: String?) -> [(name: String, count: Int?)] {
        let list = model.families.map { (name: $0.name, count: Optional($0.count)) }
        guard let chosen, !list.contains(where: { $0.name == chosen }) else { return list }
        return list + [(name: chosen, count: nil)]
    }

    private func binding<T>(_ key: WritableKeyPath<GamesQuery, T>) -> Binding<T> {
        Binding(
            get: { model.query[keyPath: key] },
            set: { value in model.filter { $0[keyPath: key] = value } })
    }

    private func lessonChip(_ name: String) -> some View {
        Button {
            model.filter { $0.lesson = nil }
        } label: {
            HStack(spacing: 6) {
                Text(name)
                Image(systemName: "xmark")
                    .font(.system(size: 12, weight: .semibold))
                    .accessibilityHidden(true)
            }
            .font(.ui(15, relativeTo: .subheadline, weight: .medium))
            .foregroundStyle(Color.ch(.foreground))
            .padding(.horizontal, 14)
            .frame(minHeight: 44)
            .background(Color.ch(.muted), in: Capsule())
            .contentShape(Capsule())
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Show every opening, not only the \(name)")
    }
}

// All, Wins, Losses, Draws, Left the line: each as wide as its words, so the long one fits (the
// system's segments are all one width, and don't grow with Dynamic Type).
private struct ResultSegments: View {
    @Binding var selection: GamesQuery.Result

    var body: some View {
        HStack(spacing: 0) {
            ForEach(GamesQuery.Result.allCases) { r in
                let on = r == selection
                Button {
                    selection = r
                } label: {
                    Text(r.label)
                        .font(.ui(15, relativeTo: .subheadline, weight: on ? .semibold : .regular))
                        .foregroundStyle(on ? Color.ch(.foreground) : Color.ch(.mutedForeground))
                        .fixedSize()
                        .padding(.horizontal, 6)
                        .frame(maxWidth: .infinity, minHeight: 36)
                        .background {
                            if on {
                                Capsule().fill(Color.ch(.secondary))
                                    .overlay(
                                        Capsule().stroke(
                                            Color.ch(.primary).opacity(0.6), lineWidth: 1))
                            }
                        }
                        .padding(.vertical, 4)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityAddTraits(on ? .isSelected : [])
                .accessibilityIdentifier("games-result-\(r.rawValue)")
            }
        }
        .padding(.horizontal, 4)
        .background(Color.ch(.muted), in: Capsule())
        .sensoryFeedback(.selection, trigger: selection)
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Result")
    }
}

// One filter as a compact menu: its name, or what it's set to. A long opening name is cut short
// rather than pushing the row onto a second line; VoiceOver reads it whole.
private struct FilterMenu<Options: View>: View {
    let name: String
    let value: String?
    let active: Bool
    @ViewBuilder let options: () -> Options
    // The least a set menu asks for; an unset one shows its name whole.
    @ScaledMetric(relativeTo: .subheadline) private var least: CGFloat = 84

    var body: some View {
        Menu {
            options()
        } label: {
            HStack(spacing: 4) {
                Text(value ?? name)
                    .lineLimit(1)
                    .truncationMode(.tail)
                    .fixedSize(horizontal: value == nil, vertical: false)
                Spacer(minLength: 0)
                Image(systemName: "chevron.up.chevron.down")
                    .font(.system(size: 11, weight: .semibold))
                    .foregroundStyle(Color.ch(.mutedForeground))
            }
            .font(.ui(15, relativeTo: .subheadline, weight: active ? .medium : .regular))
            .foregroundStyle(active ? Color.ch(.foreground) : Color.ch(.mutedForeground))
            .padding(.horizontal, 11)
            .frame(
                minWidth: value == nil ? nil : least, idealWidth: value == nil ? nil : least,
                maxWidth: .infinity, minHeight: 44, alignment: .leading
            )
            .background(Color.ch(.muted), in: Capsule())
            .overlay {
                if active { Capsule().stroke(Color.ch(.primary).opacity(0.6), lineWidth: 1) }
            }
            .contentShape(Capsule())
        }
        .accessibilityLabel(name)
        .accessibilityValue(value ?? "Any")
        .accessibilityIdentifier("games-filter-\(name.lowercased())")
    }
}
