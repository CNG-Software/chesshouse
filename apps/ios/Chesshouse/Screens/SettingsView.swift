// Settings, a sheet from the profile button (the site's "Board and theme" dialog, plus practice,
// the account and reminders): appearance, board, pieces with their credit, sound, the daily goal
// and hiding moves while drilling, then the account, reminders and licences.
import SwiftUI

struct SettingsView: View {
    @AppStorage(Appearance.storageKey) private var appearance = Appearance.fallback.rawValue
    @AppStorage("board") private var boardId = GeneratedTheme.defaultBoard
    @AppStorage("pieces") private var pieceSet = GeneratedTheme.defaultPieces
    @AppStorage("sound") private var sound = true
    @AppStorage(Prefs.dailyGoalKey) private var dailyGoal = Prefs.dailyGoalDefault
    @AppStorage(Prefs.hideDrillMovesKey) private var hideDrillMoves = false

    private let columns = [GridItem(.adaptive(minimum: 72), spacing: 12)]

    var body: some View {
        Form {
            Section {
                Picker("Appearance", selection: $appearance) {
                    ForEach(Appearance.allCases) { a in
                        Text(a.label).tag(a.rawValue)
                    }
                }
                .pickerStyle(.segmented)
                .listRowBackground(Color.clear)
                .listRowInsets(EdgeInsets(top: 4, leading: 0, bottom: 4, trailing: 0))
            } header: {
                SettingsHeader("Appearance")
            }

            Section {
                LazyVGrid(columns: columns, alignment: .leading, spacing: 14) {
                    ForEach(Boards.all) { b in
                        SwatchButton(
                            name: b.name, selected: boardId == b.id, action: { boardId = b.id }
                        ) {
                            BoardSwatch(theme: b)
                        }
                    }
                }
                .padding(.vertical, 8)
                .warmRow()
                BoardPreview()
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 8)
                    .warmRow()
            } header: {
                SettingsHeader("Board")
            }

            Section {
                LazyVGrid(columns: columns, alignment: .leading, spacing: 14) {
                    ForEach(PieceSets.all) { set in
                        SwatchButton(
                            name: set.name, selected: pieceSet == set.id,
                            action: { pieceSet = set.id }
                        ) {
                            PieceSwatch(set: set.id, boardId: boardId)
                        }
                    }
                }
                .padding(.vertical, 8)
                .warmRow()
                if let set = PieceSets.all.first(where: { $0.id == pieceSet }) {
                    PieceCredit(set: set).warmRow()
                }
            } header: {
                SettingsHeader("Pieces")
            }

            Section {
                Toggle("Sound", isOn: $sound)
                    .font(.ui(17))
                    .warmRow()
            } footer: {
                Text("A wooden tock on every move.").font(.ui(13, relativeTo: .footnote))
            }

            Section {
                Picker("Daily goal", selection: $dailyGoal) {
                    ForEach(Prefs.dailyGoalChoices, id: \.self) { n in
                        Text("\(n) lines a day").tag(n)
                    }
                }
                .font(.ui(17))
                .warmRow()
                Toggle("Hide moves while drilling", isOn: $hideDrillMoves)
                    .font(.ui(17))
                    .warmRow()
            } header: {
                SettingsHeader("Practice")
            } footer: {
                Text("The move list appears when the line is finished.")
                    .font(.ui(13, relativeTo: .footnote))
            }

            AccountSettingsSection().warmRow()
            RemindersSettingsSection().warmRow()

            Section {
                LabeledContent("Version", value: Self.version).warmRow()
                Text(
                    "Lessons are our own writing. Opening names come from the Lichess catalog (CC0)."
                )
                .warmRow()
                Text("Fonts: Newsreader and Inter, SIL Open Font License.")
                    .warmRow()
                NavigationLink("Acknowledgements") { AcknowledgementsView() }
                    .warmRow()
            } header: {
                SettingsHeader("About")
            }
            .font(.ui(15, relativeTo: .subheadline))
        }
        .font(.ui(17))  // Inter for the interface, here as everywhere
        .textCase(nil)
        .scrollContentBackground(.hidden)
        .background(Color.ch(.background))
        .navigationTitle("Settings")
    }

    private static var version: String {
        let info = Bundle.main.infoDictionary
        let short = info?["CFBundleShortVersionString"] as? String ?? "1.0"
        let build = info?["CFBundleVersion"] as? String ?? "1"
        return "\(short) (\(build))"
    }
}

// A Settings section header, in Inter like the rest of the interface.
struct SettingsHeader: View {
    let title: String
    init(_ title: String) { self.title = title }
    var body: some View {
        Text(title)
            .font(.ui(14, relativeTo: .footnote, weight: .medium))
            .foregroundStyle(Color.ch(.mutedForeground))
    }
}

// A choosable swatch with its name under it; the chosen one gets a brass ring.
private struct SwatchButton<Swatch: View>: View {
    let name: String
    let selected: Bool
    let action: () -> Void
    @ViewBuilder let swatch: () -> Swatch

    var body: some View {
        Button(action: action) {
            VStack(spacing: 6) {
                swatch()
                    .frame(width: 60, height: 60)
                    .padding(3)
                    .overlay(
                        RoundedRectangle(cornerRadius: 10)
                            .stroke(selected ? Color.ch(.primary) : Color.clear, lineWidth: 2.5))
                Text(name)
                    .font(.ui(12, relativeTo: .caption, weight: selected ? .semibold : .regular))
                    .foregroundStyle(selected ? Color.ch(.foreground) : Color.ch(.mutedForeground))
                    .lineLimit(2)
                    .multilineTextAlignment(.center)
                    .frame(maxWidth: 76)
            }
            .frame(maxWidth: .infinity)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(name)
        .accessibilityAddTraits(selected ? [.isSelected] : [])
    }
}

// A board's colours: two by two squares in its frame.
private struct BoardSwatch: View {
    let theme: BoardTheme
    var body: some View {
        ZStack {
            RoundedRectangle(cornerRadius: 8).fill(theme.frame.color)
            Grid(horizontalSpacing: 0, verticalSpacing: 0) {
                GridRow {
                    theme.squareLight.color
                    theme.squareDark.color
                }
                GridRow {
                    theme.squareDark.color
                    theme.squareLight.color
                }
            }
            .clipShape(RoundedRectangle(cornerRadius: 3))
            .padding(6)
        }
    }
}

// A piece set: its knight on a light square of the chosen board.
private struct PieceSwatch: View {
    let set: String
    let boardId: String
    var body: some View {
        let theme = Boards.theme(boardId)
        ZStack {
            RoundedRectangle(cornerRadius: 8).fill(theme.squareLight.color)
            Image(PieceSets.imageName(set: set, piece: "wN"))
                .resizable()
                .scaledToFit()
                .padding(6)
        }
    }
}

// The opening position on the chosen board and pieces, so a choice shows at once.
private struct BoardPreview: View {
    var body: some View {
        MiniBoard(
            fen: "r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 3 3",
            orientation: .white
        )
        .frame(maxWidth: 220)
        .accessibilityHidden(true)
    }
}

// "Pieces: Classic by Colin M.L. Burnett, BSD", linking to the licence (CLAUDE.md: the dialog
// credits the chosen set).
private struct PieceCredit: View {
    let set: PieceSetInfo
    var body: some View {
        if let url = URL(string: set.licenceUrl) {
            Link(destination: url) {
                Text("Pieces: \(set.name) by \(set.author), \(set.licence)")
                    .font(.ui(14, relativeTo: .footnote))
                    .frame(minHeight: 44, alignment: .leading)
            }
        } else {
            Text("Pieces: \(set.name) by \(set.author), \(set.licence)")
                .font(.ui(14, relativeTo: .footnote))
                .foregroundStyle(Color.ch(.mutedForeground))
        }
    }
}
