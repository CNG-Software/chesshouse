// The game viewer's evaluation graph, which is also its scrubber (the web's
// components/games/eval-graph.tsx): White's winning chance at each position, as a flat area in
// the board's own square colours (White's share light and from the bottom, Black's dark; no
// gradient), like the evaluation bar. A position without an evaluation leaves the plain track, and
// a gap is never drawn across: Lichess usually knows only the opening. Under the area, the
// learner's inaccuracies, mistakes and blunders, each its own shape; a thin line through it where
// the game left our line; and a thicker one, with a knob, for the position on the board. Tap or
// drag sideways to scrub; VoiceOver adjusts it a move at a time and hears the evaluation.
import SwiftUI

struct EvalGraph: View {
    struct Slip: Equatable {
        let at: Int  // the position the move led to
        let kind: MoveVerdict
    }

    let best: [EvalLine?]  // the best line at each position, from the start; nil: unknown
    let position: Int
    let exit: Int?  // the position before the move that left our line
    let slips: [Slip]  // the learner's
    let onScrub: (Int) -> Void
    @AppStorage("board") private var board = GeneratedTheme.defaultBoard
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var width: CGFloat = 0
    @State private var scrubbing: Bool?  // nil until a drag shows its direction
    // Falls back to false when the drag ends and when the scroll view takes it over (a cancelled
    // drag never reaches onEnded).
    @GestureState private var dragging = false

    private static let area: CGFloat = 44
    private static let marks: CGFloat = 14  // the lane under the area
    private static let edge: CGFloat = 6  // room for a mark or the knob at either end
    private var total: Int { best.count - 1 }

    var body: some View {
        let theme = Boards.theme(board)
        ZStack(alignment: .topLeading) {
            Canvas { context, size in draw(context, size, theme) }
            // The position on the board.
            ZStack(alignment: .top) {
                Capsule().fill(Color.ch(.primary))
                    .frame(width: 3, height: Self.area + 4)
                Circle().fill(Color.ch(.primary)).frame(width: 10, height: 10)
                    .overlay(Circle().stroke(Color.ch(.background), lineWidth: 1))
            }
            .offset(x: x(position, width) - 5, y: -4)
            .animation(reduceMotion ? nil : .easeOut(duration: 0.2), value: position)
        }
        .frame(height: Self.area + Self.marks)
        .onGeometryChange(for: CGFloat.self) {
            $0.size.width
        } action: {
            width = $0
        }
        .contentShape(Rectangle())
        .onTapGesture { loc in onScrub(ply(at: loc.x)) }
        // Alongside the scroll view, and only once the drag is clearly sideways, so a vertical
        // scroll that starts here still scrolls.
        .simultaneousGesture(
            DragGesture(minimumDistance: 4)
                .updating($dragging) { _, dragging, _ in dragging = true }
                .onChanged { v in
                    if scrubbing == nil {
                        scrubbing = abs(v.translation.width) > abs(v.translation.height)
                    }
                    guard scrubbing == true else { return }
                    let p = ply(at: v.location.x)
                    if p != position { onScrub(p) }
                }
        )
        .onChange(of: dragging) { _, now in
            if !now { scrubbing = nil }
        }
        .accessibilityElement()
        .accessibilityLabel("Move")
        .accessibilityValue(spoken)
        .accessibilityAdjustableAction { direction in
            switch direction {
            case .increment: if position < total { onScrub(position + 1) }
            case .decrement: if position > 0 { onScrub(position - 1) }
            @unknown default: break
            }
        }
        .accessibilityIdentifier("eval-graph")
    }

    // "Move 9, Black. Your mistake. Black is better, −1.1"
    private var spoken: String {
        let place =
            position == 0
            ? "The starting position"
            : "Move \((position - 1) / 2 + 1), \((position - 1) % 2 == 0 ? "White" : "Black")"
        let slip = slips.first { $0.at == position }.map {
            "Your \(GameReplayView.word($0.kind).lowercased())"
        }
        let left = position == exit ? "The game left the line here" : nil
        let evaluation = best.indices.contains(position) ? best[position] : nil
        return [place, slip, left, evaluation.map(MoveVerdicts.words)].compactMap { $0 }
            .joined(separator: ". ")
    }

    // MARK: - Where things are

    private func x(_ p: Int, _ width: CGFloat) -> CGFloat { x(CGFloat(p), width) }

    private func x(_ p: CGFloat, _ width: CGFloat) -> CGFloat {
        Self.edge + p / CGFloat(max(1, total)) * max(0, width - 2 * Self.edge)
    }

    private func ply(at x: CGFloat) -> Int {
        let room = width - 2 * Self.edge
        guard room > 0 else { return position }
        return max(0, min(total, Int(((x - Self.edge) / room * CGFloat(total)).rounded())))
    }

    // MARK: - Drawing

    private func draw(_ context: GraphicsContext, _ size: CGSize, _ theme: BoardTheme) {
        let track = CGRect(
            x: Self.edge, y: 0, width: max(0, size.width - 2 * Self.edge), height: Self.area)
        let outline = Path(roundedRect: track, cornerRadius: 3)
        context.fill(outline, with: .color(.ch(.secondary)))
        var inside = context
        inside.clip(to: outline)
        for run in runs { area(run, inside, size.width, theme) }
        context.stroke(outline, with: .color(.ch(.border)), lineWidth: 1)
        if let exit {
            let line = CGRect(
                x: x(exit, size.width) - 1, y: 0, width: 2, height: Self.area + Self.marks)
            context.fill(Path(line.insetBy(dx: -1, dy: 0)), with: .color(.ch(.background)))
            context.fill(Path(line), with: .color(.ch(.foreground)))
        }
        for s in slips {
            let c = CGPoint(x: x(s.at, size.width), y: Self.area + Self.marks - 5)
            SlipMark.draw(s.kind, in: context, center: c)
        }
    }

    // Neighbouring positions that all have an evaluation, with White's chance at each.
    private var runs: [(from: Int, chances: [Double])] {
        var out: [(from: Int, chances: [Double])] = []
        var open = false
        for (p, line) in best.enumerated() {
            guard let line else {
                open = false
                continue
            }
            if !open { out.append((from: p, chances: [])) }
            open = true
            out[out.count - 1].chances.append(MoveVerdicts.winChance(line, .white))
        }
        return out
    }

    // One run: each position owns half a move either side of it, so a lone one still shows, and
    // nothing reaches into the unknown.
    private func area(
        _ run: (from: Int, chances: [Double]), _ context: GraphicsContext, _ width: CGFloat,
        _ theme: BoardTheme
    ) {
        let to = run.from + run.chances.count - 1
        let left = x(max(0, CGFloat(run.from) - 0.5), width)
        let right = x(min(CGFloat(total), CGFloat(to) + 0.5), width)
        let y = { (chance: Double) in Self.area * CGFloat(1 - chance) }
        context.fill(
            Path(CGRect(x: left, y: 0, width: right - left, height: Self.area)),
            with: .color(theme.squareDark.color))
        var white = Path()
        white.move(to: CGPoint(x: left, y: Self.area))
        white.addLine(to: CGPoint(x: left, y: y(run.chances[0])))
        for (k, chance) in run.chances.enumerated() {
            white.addLine(to: CGPoint(x: x(run.from + k, width), y: y(chance)))
        }
        white.addLine(to: CGPoint(x: right, y: y(run.chances[run.chances.count - 1])))
        white.addLine(to: CGPoint(x: right, y: Self.area))
        white.closeSubpath()
        context.fill(white, with: .color(theme.squareLight.color))
        // The even line.
        context.fill(
            Path(CGRect(x: left, y: Self.area / 2 - 0.5, width: right - left, height: 1)),
            with: .color(theme.ink.color))
    }
}

// A small ring, a diamond and a larger triangle: told apart without their colour.
private struct SlipMark: View {
    let kind: MoveVerdict

    var body: some View {
        Canvas { context, size in
            Self.draw(kind, in: context, center: CGPoint(x: size.width / 2, y: size.height / 2))
        }
        .frame(width: 11, height: 11)
    }

    static func draw(_ kind: MoveVerdict, in context: GraphicsContext, center c: CGPoint) {
        switch kind {
        case .inaccuracy:
            context.stroke(
                Path(ellipseIn: CGRect(x: c.x - 3, y: c.y - 3, width: 6, height: 6)),
                with: .color(.ch(.mutedForeground)), lineWidth: 1.5)
        case .mistake:
            context.fill(
                polygon([(0, -4.5), (4.5, 0), (0, 4.5), (-4.5, 0)], c),
                with: .color(.ch(.destructive)))
        case .blunder:
            context.fill(
                polygon([(0, -5), (5.5, 5), (-5.5, 5)], c), with: .color(.ch(.destructive)))
        default: break
        }
    }

    private static func polygon(_ points: [(CGFloat, CGFloat)], _ c: CGPoint) -> Path {
        var path = Path()
        path.addLines(points.map { CGPoint(x: c.x + $0.0, y: c.y + $0.1) })
        path.closeSubpath()
        return path
    }
}

// What the marks mean. The graph says the same in words, so VoiceOver skips it.
struct GraphKey: View {
    let exit: Bool

    var body: some View {
        ViewThatFits(in: .horizontal) {
            HStack(spacing: 12) { items }.fixedSize()
            VStack(alignment: .leading, spacing: 4) { items }
        }
        .font(.ui(13, relativeTo: .caption))
        .foregroundStyle(Color.ch(.mutedForeground))
        .frame(maxWidth: .infinity)
        .accessibilityHidden(true)
    }

    @ViewBuilder private var items: some View {
        Text("Your moves:")
        ForEach([MoveVerdict.inaccuracy, .mistake, .blunder], id: \.self) { kind in
            HStack(spacing: 4) {
                SlipMark(kind: kind)
                Text(GameReplayView.word(kind).lowercased())
            }
        }
        if exit {
            HStack(spacing: 5) {
                Rectangle().fill(Color.ch(.foreground)).frame(width: 2, height: 12)
                Text("left the line")
            }
        }
    }
}
