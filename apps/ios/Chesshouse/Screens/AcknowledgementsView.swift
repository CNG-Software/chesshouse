// Acknowledgements, from Settings > About: every Swift package in the built app, the diagram
// reader's networks, the fonts and the piece sets, each with its licence text as shipped in the bundle. The package licences are
// copied from the SPM checkouts into Resources/Licenses/<package>.txt; the other licences ship
// beside their files (the reader's as Resources/Generated/ScanLicenses/fenshot.txt).
import SwiftUI

struct AcknowledgementsView: View {
    private struct Package: Identifiable {
        let id: String  // the SPM identity, also the licence file's name
        let author: String
        let licence: String
    }

    // Package.resolved, in full: supabase-swift and its dependencies, plus swift-fsrs.
    private static let packages = [
        Package(id: "supabase-swift", author: "Supabase", licence: "MIT"),
        Package(id: "swift-fsrs", author: "Ben Smiley", licence: "MIT"),
        Package(id: "swift-asn1", author: "Apple", licence: "Apache 2.0"),
        Package(id: "swift-crypto", author: "Apple", licence: "Apache 2.0"),
        Package(id: "swift-http-types", author: "Apple", licence: "Apache 2.0"),
        Package(id: "swift-clocks", author: "Point-Free", licence: "MIT"),
        Package(id: "swift-concurrency-extras", author: "Point-Free", licence: "MIT"),
        Package(id: "swift-issue-reporting", author: "Point-Free", licence: "MIT"),
        Package(id: "xctest-dynamic-overlay", author: "Point-Free", licence: "MIT"),
    ]

    var body: some View {
        List {
            Section {
                ForEach(Self.packages) { p in
                    row(p.id, detail: "\(p.author), \(p.licence)", file: p.id)
                }
            } header: {
                SettingsHeader("Software")
            }
            Section {
                // fenshot's networks, which name the piece on each square of a diagram.
                row("fenshot", detail: "Danubian Research AG, MIT", file: "fenshot")
            } header: {
                SettingsHeader("Diagram reader")
            }
            Section {
                row("Newsreader", detail: "SIL Open Font License", file: "OFL-Newsreader")
                row("Inter", detail: "SIL Open Font License", file: "OFL-Inter")
            } header: {
                SettingsHeader("Fonts")
            }
            Section {
                ForEach(PieceSets.all) { set in
                    row(
                        set.name, detail: "\(set.author), \(set.licence)",
                        file: "\(set.id)-LICENSE")
                }
            } header: {
                SettingsHeader("Pieces")
            }
        }
        .warmList()
        .textCase(nil)
        .navigationTitle("Acknowledgements")
        .navigationBarTitleDisplayMode(.inline)
    }

    private func row(_ title: String, detail: String, file: String) -> some View {
        NavigationLink {
            LicenceText(title: title, file: file)
        } label: {
            VStack(alignment: .leading, spacing: 2) {
                Text(title).font(.ui(17))
                Text(detail)
                    .font(.ui(14, relativeTo: .footnote))
                    .foregroundStyle(Color.ch(.mutedForeground))
            }
            .padding(.vertical, 2)
        }
        .warmRow()
    }
}

// One licence, as shipped in the bundle.
private struct LicenceText: View {
    let title: String
    let file: String

    var body: some View {
        ScrollView {
            Text(text)
                .font(.ui(13, relativeTo: .footnote))
                .foregroundStyle(Color.ch(.foreground))
                .textSelection(.enabled)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(16)
        }
        .background(Color.ch(.background))
        .navigationTitle(title)
        .navigationBarTitleDisplayMode(.inline)
    }

    private var text: String {
        Bundle.main.url(forResource: file, withExtension: "txt")
            .flatMap { try? String(contentsOf: $0, encoding: .utf8) }
            ?? "The licence text is missing from this build."
    }
}
