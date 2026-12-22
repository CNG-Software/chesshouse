// A small static board for lists (the site's components/board/mini-board.tsx): the chosen
// board's squares, the chosen piece set and an optional arrow. No frame, no interaction. The
// row it sits in describes it to VoiceOver, so the thumbnail itself is hidden.
import SwiftUI

struct MiniBoard: View {
    let fen: String
    let orientation: Side
    let arrow: Arrow?

    init(fen: String, orientation: Side, arrow: Arrow? = nil) {
        self.fen = fen
        self.orientation = orientation
        self.arrow = arrow
    }

    @AppStorage("board") private var boardId = GeneratedTheme.defaultBoard
    @AppStorage("pieces") private var pieceSet = GeneratedTheme.defaultPieces
    @Environment(\.displayScale) private var displayScale

    var body: some View {
        let theme = Boards.theme(boardId)
        GeometryReader { geo in
            let side = min(geo.size.width, geo.size.height)
            let square = side / 8
            ZStack(alignment: .topLeading) {
                Canvas { context, _ in
                    context.fill(
                        Path(CGRect(x: 0, y: 0, width: side, height: side)),
                        with: .color(theme.squareDark.color))
                    for y in 0..<8 {
                        for x in 0..<8 where Squares.isLight(x: x, y: y) {
                            context.fill(
                                Path(pixelRect(x: x, y: y, square: square)),
                                with: .color(theme.squareLight.color))
                        }
                    }
                }
                ForEach(Array(Placement.parse(fen)), id: \.key) { name, piece in
                    PieceArt.image(set: pieceSet, piece: piece)
                        .frame(width: square, height: square)
                        .position(Squares.center(name, orientation, size: square))
                }
                if let arrow {
                    Canvas { context, _ in
                        ArrowShape.draw(
                            [arrow], in: context, square: square, orientation: orientation,
                            theme: theme, style: ArrowShape.mini)
                    }
                }
            }
            .frame(width: side, height: side)
            .clipShape(RoundedRectangle(cornerRadius: 3))
            .position(x: geo.size.width / 2, y: geo.size.height / 2)
        }
        .aspectRatio(1, contentMode: .fit)
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }

    // Square edges snapped to device pixels, so thumbnails stay crisp with no seams.
    private func pixelRect(x: Int, y: Int, square: CGFloat) -> CGRect {
        func snap(_ v: CGFloat) -> CGFloat { (v * displayScale).rounded() / displayScale }
        let x0 = snap(CGFloat(x) * square)
        let y0 = snap(CGFloat(y) * square)
        return CGRect(
            x: x0, y: y0, width: snap(CGFloat(x + 1) * square) - x0,
            height: snap(CGFloat(y + 1) * square) - y0)
    }
}
