// "Check the position" after a scan, and "Set up a position" without one (the site's
// setup-flow.tsx): the board that was read beside the straightened diagram, both the same way up,
// a palette to correct it with, whose move it is, castling, and "Use this position". The picture,
// the whole board and the palette fit one screen; the rest is a scroll below, and the way out
// stays at the bottom.
import SwiftUI

struct PositionEditorView: View {
    let model: ScanModel
    let onEnlarge: () -> Void  // the picture, large
    let onUse: () -> Void

    private enum Tool: Equatable {
        case piece(String), empty
        var piece: String? {
            if case .piece(let p) = self { return p }
            return nil
        }
    }

    // Either a piece from the palette, which stays picked for square after square, or a square
    // waiting for its piece; never both.
    @State private var tool: Tool?
    @State private var selected: Int?
    @AppStorage("board") private var boardId = GeneratedTheme.defaultBoard
    @AppStorage("pieces") private var pieceSet = GeneratedTheme.defaultPieces
    @Environment(\.dynamicTypeSize) private var typeSize

    private static let key: CGFloat = 44  // a palette button's height
    private static let gap: CGFloat = 10

    var body: some View {
        let problem = model.draft.problem
        GeometryReader { geo in
            let sizes = sizes(geo.size)
            ScrollView {
                VStack(alignment: .leading, spacing: Self.gap) {
                    if let diagram = model.diagram { check(diagram, side: sizes.picture) }
                    PositionBoard(
                        draft: model.draft, selected: selected, onTap: tap
                    )
                    .frame(maxWidth: sizes.board)
                    .frame(maxWidth: .infinity)
                    palette
                    settings.padding(.top, 10)
                    actions
                }
                .padding(.horizontal, 16)
                .padding(.top, 4)
                .padding(.bottom, 24)
            }
        }
        .safeAreaInset(edge: .bottom, spacing: 0) { footer(problem) }
        .background(Color.ch(.background))
        .onChange(of: problem) { _, now in if let now { Announce.say(now.text) } }
    }

    // The board gives way to the picture and the palette on a short screen, and the picture grows
    // into the room a tall one leaves.
    private func sizes(_ room: CGSize) -> (board: CGFloat, picture: CGFloat) {
        let widest = min(560, room.width - 32)
        let palette = 2 * Self.key + 4
        guard model.diagram != nil else {
            let left = room.height - palette - 2 * Self.gap
            return (min(widest, max(256, left)), 0)
        }
        let left = room.height - palette - 3 * Self.gap
        let picture = min(132, max(84, left - widest))
        return (min(widest, max(256, left - picture)), picture)
    }

    // MARK: - The diagram

    private func check(_ image: CGImage, side: CGFloat) -> some View {
        let n = model.draft.unsure.count
        return HStack(spacing: 14) {
            thumbnail(image, side: side)
            VStack(alignment: .leading, spacing: 6) {
                Text(
                    model.straight == nil
                        ? "Tap the picture to see it large."
                        : "Check this against your diagram."
                )
                .font(.prose(18))
                .foregroundStyle(Color.ch(.foreground))
                .fixedSize(horizontal: false, vertical: true)
                if n > 0 {
                    HStack(spacing: 6) {
                        UnsureBadge(size: 18)
                        Text(StatusText.plural(n, "square to check", "squares to check"))
                            .font(.ui(15, relativeTo: .subheadline, weight: .medium))
                            .foregroundStyle(Color.ch(.foreground))
                    }
                    .accessibilityElement(children: .combine)
                    .accessibilityIdentifier("squares-to-check")
                }
            }
            Spacer(minLength: 0)
        }
    }

    // Small on a phone, so a tap shows it large (ScanFlowView).
    private func thumbnail(_ image: CGImage, side: CGFloat) -> some View {
        Button(action: onEnlarge) {
            Image(decorative: image, scale: 1)
                .resizable()
                .aspectRatio(contentMode: .fit)
                .frame(width: side, height: side)
                .clipShape(RoundedRectangle(cornerRadius: 6))
                .overlay {
                    RoundedRectangle(cornerRadius: 6).strokeBorder(Color.ch(.border), lineWidth: 1)
                }
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Enlarge the picture")
        .accessibilityIdentifier("enlarge-picture")
    }

    // MARK: - Correcting

    private func tap(_ i: Int) {
        if let tool {
            put(tool.piece, at: i)
        } else {
            model.draft.checked(i)
            selected = selected == i ? nil : i
        }
    }

    private func pick(_ t: Tool) {
        if let square = selected {
            put(t.piece, at: square)
            selected = nil
        } else {
            tool = tool == t ? nil : t
        }
    }

    private func put(_ piece: String?, at i: Int) {
        let changed = model.draft.cells[i] != piece
        model.draft.put(piece, at: i)
        guard changed else { return }
        Haptics.play(.move)
        Sound.play(.move)
        Announce.say(
            "\(PositionDraft.square(i)), \(piece.map(Placement.spoken) ?? "empty")")
    }

    private var palette: some View {
        HStack(spacing: 4) {
            VStack(spacing: 4) {
                ForEach(["w", "b"], id: \.self) { side in
                    HStack(spacing: 4) {
                        ForEach(["K", "Q", "R", "B", "N", "P"], id: \.self) {
                            paletteKey(side + $0)
                        }
                    }
                }
            }
            .frame(maxWidth: .infinity)
            .layoutPriority(1)
            Button {
                pick(.empty)
            } label: {
                VStack(spacing: 6) {
                    Image(systemName: "square.dashed").font(.system(size: 20))
                    Text("Empty square")
                        .font(.custom("Inter", fixedSize: 11).weight(.medium))
                        .multilineTextAlignment(.center)
                }
                .foregroundStyle(Color.ch(.foreground))
                .frame(width: 50, height: 2 * Self.key + 4)
                .background(Color.ch(.muted), in: RoundedRectangle(cornerRadius: 8))
                .overlay { pickedRing(tool == .empty) }
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Empty square")
            .accessibilityAddTraits(tool == .empty ? .isSelected : [])
            .accessibilityIdentifier("palette-empty")
        }
        .frame(maxWidth: 560)
        .frame(maxWidth: .infinity)
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Pieces")
        .accessibilityHint("Pick a piece, then tap squares, or tap a square first")
    }

    // On the board's light square, where every piece of every set can be seen.
    private func paletteKey(_ piece: String) -> some View {
        let picked = tool == .piece(piece)
        return Button {
            pick(.piece(piece))
        } label: {
            PieceArt.image(set: pieceSet, piece: piece)
                .padding(3)
                .frame(maxWidth: .infinity)
                .frame(height: Self.key)
                .background(
                    Boards.theme(boardId).squareLight.color, in: RoundedRectangle(cornerRadius: 8)
                )
                .overlay { pickedRing(picked) }
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(Placement.spoken(piece).capitalizedFirst)
        .accessibilityAddTraits(picked ? .isSelected : [])
        .accessibilityIdentifier("palette-\(piece)")
    }

    // Two rings, so the picked one shows against any board's light square in either appearance.
    @ViewBuilder private func pickedRing(_ on: Bool) -> some View {
        if on {
            RoundedRectangle(cornerRadius: 8).strokeBorder(Color.ch(.primary), lineWidth: 3)
            RoundedRectangle(cornerRadius: 5).strokeBorder(Color.ch(.background), lineWidth: 1.5)
                .padding(3)
        } else {
            RoundedRectangle(cornerRadius: 8).strokeBorder(Color.ch(.border), lineWidth: 1)
        }
    }

    // MARK: - Whose move, castling, which side is at the bottom

    private static let rights: [(right: Character, title: String)] = [
        ("K", "White castles short"), ("Q", "White castles long"),
        ("k", "Black castles short"), ("q", "Black castles long"),
    ]

    private var settings: some View {
        let possible = model.draft.possibleRights
        let rights = Self.rights.filter { possible.contains($0.right) }
        return VStack(alignment: .leading, spacing: 12) {
            turn
            VStack(spacing: 0) {
                ForEach(rights, id: \.right) { r in
                    row(
                        r.title,
                        Binding(
                            get: { model.draft.allows(r.right) },
                            set: { model.draft.allow(r.right, $0) }))
                    Divider().overlay(Color.ch(.border))
                }
                row(
                    "Black at the bottom",
                    Binding(
                        get: { model.draft.orientation == .black },
                        set: { if $0 != (model.draft.orientation == .black) { turnAround() } }))
            }
            .background(Color.ch(.card), in: RoundedRectangle(cornerRadius: 14))
            .overlay(RoundedRectangle(cornerRadius: 14).stroke(Color.ch(.border), lineWidth: 1))
        }
    }

    private func turnAround() {
        guard model.diagram != nil else { return model.draft.flip() }
        model.draft.turnAround()
        // The square waiting for a piece stays where it is on the screen, too.
        selected = selected.map { 63 - $0 }
    }

    @ViewBuilder private var turn: some View {
        let picker = Picker(
            "Side to move",
            selection: Binding(get: { model.draft.turn }, set: { model.draft.turn = $0 })
        ) {
            Text("White to move").tag(Side.white)
            Text("Black to move").tag(Side.black)
        }
        if typeSize.isAccessibilitySize {
            picker.pickerStyle(.inline).labelsHidden()
        } else {
            picker.pickerStyle(.segmented)
        }
    }

    private func row(_ title: String, _ on: Binding<Bool>) -> some View {
        Toggle(isOn: on) {
            Text(title).font(.ui(17)).foregroundStyle(Color.ch(.foreground))
        }
        .tint(Color.ch(.primary))
        .padding(.horizontal, 14)
        .padding(.vertical, 6)
        .frame(minHeight: 48)
    }

    // MARK: - Actions

    private var actions: some View {
        ActionRow {
            if model.straight == nil {
                Button("Starting position") {
                    selected = nil
                    model.draft.setUpStart()
                }
            }
            Button("Clear the board") {
                selected = nil
                model.draft.clear()
            }
            if model.picture != nil {
                Button("Adjust the corners") { model.adjustCorners() }
            }
        }
        .buttonStyle(.secondaryAction)
    }

    // "Use this position", with what's wrong beside it while it can't be used.
    private func footer(_ problem: PositionProblem?) -> some View {
        let layout =
            typeSize.isAccessibilitySize
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 8))
            : AnyLayout(HStackLayout(spacing: 12))
        return layout {
            if let problem {
                Text(problem.text)
                    .font(.ui(14, relativeTo: .footnote))
                    .foregroundStyle(Color.ch(.foreground))
                    .lineLimit(3)
                    .minimumScaleFactor(0.8)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .accessibilityIdentifier("position-problem")
            }
            Button(action: onUse) {
                Text("Use this position")
                    .lineLimit(1)
                    .fixedSize()
                    .frame(maxWidth: problem == nil ? .infinity : nil)
            }
            .buttonStyle(.primaryAction)
            .disabled(problem != nil)
            .accessibilityIdentifier("use-position")
        }
        // The same height with and without the sentence: the board is sized by what's left.
        .frame(minHeight: 52)
        .padding(.horizontal, 16)
        .padding(.vertical, 5)
        .background(Color.ch(.background))
        .overlay(alignment: .top) { Rectangle().fill(Color.ch(.border)).frame(height: 1) }
    }
}

extension String {
    fileprivate var capitalizedFirst: String { prefix(1).uppercased() + dropFirst() }
}
