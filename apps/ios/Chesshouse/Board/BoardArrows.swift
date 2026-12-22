// Lesson arrows, drawn the way react-chessboard draws them on the site: a shaft a fifth of a
// square wide that stops an eighth of a square short of the target centre, an arrowhead
// marker (its polygon "0.3 0, 2 1.25, 0.3 2.5" in shaft widths), knight moves as an L, and the
// whole arrow at 65% opacity as one layer so the head and shaft don't double up.
import SwiftUI

enum ArrowShape {
    struct Style {
        var width: CGFloat  // shaft width, in squares
        var reducer: CGFloat  // how far short of the target centre the shaft stops, in squares
        var opacity: Double
    }

    static let board = Style(width: 1 / 5, reducer: 1 / 8, opacity: 0.65)
    // Thumbnails read better with a slimmer, more opaque arrow (mini-board.tsx's ArrowLine).
    static let mini = Style(width: 0.16, reducer: 0.18, opacity: 0.9)

    static func draw(
        _ arrows: [Arrow], in context: GraphicsContext, square: CGFloat, orientation: Side,
        theme: BoardTheme, style: Style
    ) {
        for arrow in arrows {
            guard let a = Squares.cell(arrow.from, orientation),
                let b = Squares.cell(arrow.to, orientation), arrow.from != arrow.to
            else { continue }
            // Arrows from different squares into the same target stop shorter, so heads don't
            // overlap (react-chessboard's sameTargetArrowLengthReducerDenominator).
            let shared = arrows.contains { $0.from != arrow.from && $0.to == arrow.to }
            let reducer = (shared && style.reducer < 0.25 ? 0.25 : style.reducer) * square
            let w = style.width * square
            let from = CGPoint(x: (CGFloat(a.x) + 0.5) * square, y: (CGFloat(a.y) + 0.5) * square)
            let to = CGPoint(x: (CGFloat(b.x) + 0.5) * square, y: (CGFloat(b.y) + 0.5) * square)
            let dx = to.x - from.x
            let dy = to.y - from.y

            var shaft = Path()
            let end: CGPoint
            let direction: CGVector
            let knight = Set([abs(a.x - b.x), abs(a.y - b.y)]) == [1, 2]
            if knight {
                // The long leg first, then one square to the target.
                let verticalFirst = abs(dx) < abs(dy)
                let corner =
                    verticalFirst ? CGPoint(x: from.x, y: to.y) : CGPoint(x: to.x, y: from.y)
                let leg = CGVector(dx: to.x - corner.x, dy: to.y - corner.y)
                let k = (square - reducer) / square
                end = CGPoint(x: corner.x + leg.dx * k, y: corner.y + leg.dy * k)
                direction = CGVector(dx: leg.dx / square, dy: leg.dy / square)
                shaft.move(to: from)
                shaft.addLine(to: corner)
                shaft.addLine(to: end)
            } else {
                let r = hypot(dx, dy)
                end = CGPoint(
                    x: from.x + dx * (r - reducer) / r, y: from.y + dy * (r - reducer) / r)
                direction = CGVector(dx: dx / r, dy: dy / r)
                shaft.move(to: from)
                shaft.addLine(to: end)
            }

            // The head, in marker units (shaft widths) with its reference point (1.25, 1.25)
            // on the shaft's end.
            let n = CGVector(dx: -direction.dy, dy: direction.dx)
            func marker(_ mx: CGFloat, _ my: CGFloat) -> CGPoint {
                CGPoint(
                    x: end.x + direction.dx * (mx - 1.25) * w + n.dx * (my - 1.25) * w,
                    y: end.y + direction.dy * (mx - 1.25) * w + n.dy * (my - 1.25) * w)
            }
            var head = Path()
            head.move(to: marker(0.3, 0))
            head.addLine(to: marker(2, 1.25))
            head.addLine(to: marker(0.3, 2.5))
            head.closeSubpath()

            let color = BoardColors.arrow(arrow.color, theme: theme)
            var layer = context
            layer.opacity = style.opacity
            layer.drawLayer { l in
                l.stroke(
                    shaft, with: .color(color), style: StrokeStyle(lineWidth: w, lineJoin: .miter))
                l.fill(head, with: .color(color))
            }
        }
    }
}
