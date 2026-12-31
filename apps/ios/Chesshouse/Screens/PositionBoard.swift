// The board of the check screen and the position editor: any piece on any square, by tapping. It
// looks like the lessons' board (Board/BoardView.swift) but knows no moves. A square the diagram
// reader wasn't sure of carries a ring and a question mark until it's looked at.
import SwiftUI

struct PositionBoard: View {
    let draft: PositionDraft
    let selected: Int?
    let onTap: (Int) -> Void

    @AppStorage("board") private var boardId = GeneratedTheme.defaultBoard
    @AppStorage("pieces") private var pieceSet = GeneratedTheme.defaultPieces

    var body: some View {
        let theme = Boards.theme(boardId)
        GeometryReader { geo in
            let total = min(geo.size.width, geo.size.height)
            let side = max(total - 2 * BoardFrame.rim, 0)
            ZStack {
                BoardFrame(theme: theme)
                squares(theme, side: side)
                    .frame(width: side, height: side)
                    .clipShape(RoundedRectangle(cornerRadius: 4))
            }
            .frame(width: total, height: total)
            .position(x: geo.size.width / 2, y: geo.size.height / 2)
        }
        .aspectRatio(1, contentMode: .fit)
    }

    private func squares(_ theme: BoardTheme, side: CGFloat) -> some View {
        let square = side / 8
        return ZStack {
            VStack(spacing: 0) {
                ForEach(0..<8, id: \.self) { y in
                    HStack(spacing: 0) {
                        ForEach(0..<8, id: \.self) { x in
                            cell(x: x, y: y, theme: theme, size: square)
                        }
                    }
                }
            }
            Canvas { context, _ in
                BoardCoordinates.draw(
                    in: context, square: square, orientation: draft.orientation, theme: theme)
            }
            .allowsHitTesting(false)
            .accessibilityHidden(true)
        }
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Board")
    }

    private func cell(x: Int, y: Int, theme: BoardTheme, size: CGFloat) -> some View {
        // The cells are in the FEN's order, which is the screen's from White's side.
        let i = draft.orientation == .white ? y * 8 + x : 63 - (y * 8 + x)
        let name = PositionDraft.square(i)
        let piece = draft.cells[i]
        let unsure = draft.unsure.contains(i)
        return Rectangle()
            .fill(Squares.isLight(x: x, y: y) ? theme.squareLight.color : theme.squareDark.color)
            .overlay {
                if selected == i { Rectangle().fill(theme.highlight.color.opacity(0.55)) }
            }
            .overlay { if let piece { PieceArt.image(set: pieceSet, piece: piece) } }
            .overlay { if unsure { UnsureMark(ring: theme.highlight.color, size: size) } }
            .frame(width: size, height: size)
            .contentShape(Rectangle())
            .onTapGesture { onTap(i) }
            .accessibilityElement()
            .accessibilityLabel("\(name), \(piece.map(Placement.spoken) ?? "empty")")
            .accessibilityValue(unsure ? "check this square" : "")
            .accessibilityIdentifier("edit-\(name)")
            .accessibilityAddTraits(selected == i ? [.isButton, .isSelected] : .isButton)
            .accessibilityAction { onTap(i) }
    }
}

// "Check this square": a ring in the board's highlight, which stands out from both squares of
// every board, and a question mark so it doesn't rest on colour.
private struct UnsureMark: View {
    let ring: Color
    let size: CGFloat

    var body: some View {
        Rectangle()
            .strokeBorder(ring, lineWidth: max(3, size * 0.08))
            .overlay(alignment: .topTrailing) {
                UnsureBadge(size: max(15, size * 0.4)).padding(1)
            }
            .allowsHitTesting(false)
    }
}

// The question mark on its own, also beside "3 squares to check".
struct UnsureBadge: View {
    let size: CGFloat

    var body: some View {
        Text("?")
            .font(.custom("Inter", fixedSize: size * 0.72).weight(.bold))
            .foregroundStyle(Color.ch(.background))
            .frame(width: size, height: size)
            .background(Color.ch(.foreground), in: Circle())
            .overlay(Circle().strokeBorder(Color.ch(.background), lineWidth: 1))
            .accessibilityHidden(true)
    }
}
