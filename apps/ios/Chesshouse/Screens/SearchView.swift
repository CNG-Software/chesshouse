// The Search tab (iOS 26's search role): openings and lines by name, case- and accent-insensitive
// through OpeningSearch. Empty until the learner types; openings first, then the lines that
// match by their own name or their catalog name (lines of an opening already listed only when
// the line's own name matches, so "Italian" doesn't repeat every Italian line).
import SwiftUI

struct SearchView: View {
    @State private var query = ""

    var body: some View {
        let q = OpeningSearch.trimmed(query)
        let all = ContentStore.shared.openings
        let openings = q.isEmpty ? [] : all.filter { OpeningSearch.contains($0.name, q) }
        let shown = Set(openings.map(\.slug))
        let lines: [(key: String, opening: Opening, line: Line)] =
            q.isEmpty
            ? []
            : all.flatMap { o in
                OpeningSearch.matchingLines(o, query: q)
                    .filter { !shown.contains(o.slug) || OpeningSearch.contains($0.name, q) }
                    .map { (lineKey(o.slug, $0.id), o, $0) }
            }
        List {
            if q.isEmpty {
                Section {
                    Text("Find any opening or line by name, with or without the accents.")
                        .font(.ui(15, relativeTo: .subheadline))
                        .foregroundStyle(Color.ch(.mutedForeground))
                        .listRowBackground(Color.clear)
                        .listRowInsets(EdgeInsets(top: 4, leading: 4, bottom: 4, trailing: 4))
                }
            } else if openings.isEmpty && lines.isEmpty {
                Section {
                    Text("No opening or line matches “\(q)”.")
                        .font(.ui(16))
                        .foregroundStyle(Color.ch(.mutedForeground))
                        .listRowBackground(Color.clear)
                        .listRowInsets(EdgeInsets(top: 4, leading: 4, bottom: 4, trailing: 4))
                }
            } else {
                if !openings.isEmpty {
                    Section {
                        ForEach(openings) { OpeningRow(opening: $0).warmRow() }
                    } header: {
                        SectionHeading(title: openings.count == 1 ? "Opening" : "Openings")
                    }
                }
                if !lines.isEmpty {
                    Section {
                        ForEach(lines, id: \.key) { m in
                            SearchLineRow(opening: m.opening, line: m.line).warmRow()
                        }
                    } header: {
                        SectionHeading(title: lines.count == 1 ? "Line" : "Lines")
                    }
                }
            }
        }
        .warmList()
        .navigationTitle("Search")
        .searchable(text: $query, prompt: "Find an opening or line")
        .autocorrectionDisabled()
    }
}

// A matching line: its name over its opening's, opening the line's Learn.
private struct SearchLineRow: View {
    let opening: Opening
    let line: Line

    var body: some View {
        let key = lineKey(opening.slug, line.id)
        NavigationLink(value: Route.learn(key)) {
            VStack(alignment: .leading, spacing: 2) {
                Text(line.name)
                    .font(.display(20, relativeTo: .title3, weight: .medium))
                    .foregroundStyle(Color.ch(.foreground))
                    .fixedSize(horizontal: false, vertical: true)
                Text(line.kind == .sideline ? "\(opening.name), sideline" : opening.name)
                    .font(.ui(14, relativeTo: .footnote))
                    .foregroundStyle(Color.ch(.mutedForeground))
            }
            .padding(.vertical, 4)
            .frame(minHeight: 44, alignment: .leading)
        }
        .accessibilityIdentifier("search-line-\(key)")
    }
}
