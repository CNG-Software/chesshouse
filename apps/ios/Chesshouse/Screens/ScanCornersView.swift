// "Place the corners": the whole picture with a handle on each corner of the board, when no board
// was found or the one found isn't quite right. The handles move freely by how far the finger
// moves, a drag inside the shape moves all four, and a magnifier above the finger shows what a
// handle is on. Which corner each handle is comes from where it is (ScanCorners).
import SwiftUI

struct ScanCornersView: View {
    let model: ScanModel
    let picture: ScanPicture
    let lost: Bool
    @State private var held: Held?
    @GestureState private var touching = false

    // What the finger is moving, and where that would be had the finger not moved at all.
    private enum Held {
        case handle(Int, from: ScanPoint)
        case shape(from: [ScanPoint])

        var handle: Int? {
            if case .handle(let i, _) = self { return i }
            return nil
        }
    }

    private static let handle: CGFloat = 52  // the touch area
    private static let lens: CGFloat = 116
    private static let zoom: CGFloat = 2.5  // the magnifier's, over the picture on the screen

    private static let reason = "Put one corner on each corner of the board."

    var body: some View {
        let shaped = ScanCorners.boardShaped(model.corners)
        VStack(spacing: 14) {
            VStack(alignment: .leading, spacing: 4) {
                if lost {
                    Text("No board found in this picture.")
                        .font(.display(22, relativeTo: .title3, weight: .medium))
                        .accessibilityAddTraits(.isHeader)
                }
                Text("Drag the corners onto the board.").font(.ui(16, relativeTo: .callout))
            }
            .foregroundStyle(Color.ch(.foreground))
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity, alignment: .leading)
            GeometryReader { geo in canvas(geo.size) }
                .zIndex(1)  // the magnifier may reach over the words
            VStack(spacing: 10) {
                HStack(spacing: 12) {
                    if !shaped {
                        Text(Self.reason)
                            .font(.ui(14, relativeTo: .footnote))
                            .foregroundStyle(Color.ch(.foreground))
                            .lineLimit(2)
                            .minimumScaleFactor(0.8)
                            .frame(maxWidth: .infinity, alignment: .leading)
                    }
                    Button("Read the board") { model.readAtCorners() }
                        .buttonStyle(FillActionStyle(primary: true))
                        .disabled(!shaped)
                        .accessibilityIdentifier("read-board")
                }
                // The same height with and without the reason, so the picture stays put.
                .frame(minHeight: 46)
                Group {
                    if model.checking {
                        Button("Back to the position") { model.backToPosition() }
                    } else {
                        Button("Set it up by hand") { model.setUpByHand() }
                    }
                }
                .buttonStyle(FillActionStyle(primary: false))
            }
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 8)
        .dynamicTypeSize(...DynamicTypeSize.accessibility1)  // the picture needs the room
        .background(Color.ch(.background))
        // Also when the system takes the touch away, which never ends a drag.
        .onChange(of: touching) { _, on in if !on { held = nil } }
        .onChange(of: shaped) { _, now in if !now { Announce.say(Self.reason) } }
    }

    private func canvas(_ room: CGSize) -> some View {
        // Room for half a handle around the picture: a board may reach its very edge.
        let edge = Self.handle / 2 - 12
        let scale = max(
            0.01,
            min(
                (room.width - 2 * edge) / CGFloat(picture.width),
                (room.height - 2 * edge) / CGFloat(picture.height)))
        let size = CGSize(
            width: CGFloat(picture.width) * scale, height: CGFloat(picture.height) * scale)
        let points = model.corners.map { CGPoint(x: $0.x * scale, y: $0.y * scale) }
        return ZStack(alignment: .topLeading) {
            Image(decorative: picture.image, scale: 1).resizable()
                .frame(width: size.width, height: size.height)
            if points.count == 4 {
                let order = ScanCorners.clockwise(model.corners)
                let outline = Path { p in
                    p.addLines(order.map { points[$0] })
                    p.closeSubpath()
                }
                Color.clear
                    .contentShape(outline)
                    .gesture(shapeDrag(scale))
                    .accessibilityHidden(true)
                // A casing in the page's colour keeps the line in sight on any picture.
                Group {
                    outline.stroke(Color.ch(.background), lineWidth: 4)
                    outline.stroke(Color.ch(.primary), lineWidth: 2)
                }
                .allowsHitTesting(false)
                .accessibilityHidden(true)
                ForEach(0..<4, id: \.self) { i in
                    handle(i, named: Self.names[order.firstIndex(of: i) ?? 0], at: points[i], scale)
                }
                if let i = held?.handle {
                    lens(at: points[i], outline: outline, size: size, room: room)
                }
            }
        }
        .frame(width: size.width, height: size.height)
        .coordinateSpace(.named("picture"))
        .position(x: room.width / 2, y: room.height / 2)
    }

    // MARK: - Handles

    private static let names = [
        "Top left corner", "Top right corner", "Bottom right corner", "Bottom left corner",
    ]

    private func handle(_ i: Int, named name: String, at point: CGPoint, _ scale: CGFloat)
        -> some View
    {
        ZStack {
            Circle().stroke(Color.ch(.background), lineWidth: 6)
            Circle().stroke(Color.ch(.primary), lineWidth: 3)
        }
        .frame(width: 24, height: 24)
        .frame(width: Self.handle, height: Self.handle)
        .contentShape(Circle())
        .gesture(handleDrag(i, scale))
        .position(point)
        .accessibilityElement()
        .accessibilityLabel(name)
        .accessibilityValue(
            "\(percent(model.corners[i].x, picture.width)) across, \(percent(model.corners[i].y, picture.height)) down"
        )
        // Dragging isn't possible with VoiceOver: small steps from the actions menu instead.
        .accessibilityAction(named: "Move left") { nudge(i, -1, 0) }
        .accessibilityAction(named: "Move right") { nudge(i, 1, 0) }
        .accessibilityAction(named: "Move up") { nudge(i, 0, -1) }
        .accessibilityAction(named: "Move down") { nudge(i, 0, 1) }
        .accessibilityIdentifier("corner-\(i)")
    }

    // One thing moves at a time: a second finger elsewhere does nothing.
    private func handleDrag(_ i: Int, _ scale: CGFloat) -> some Gesture {
        drag.onChanged { v in
            let by = Self.moved(v, scale)
            if held == nil {
                let now = model.corners[i]
                held = .handle(i, from: ScanPoint(x: now.x - by.x, y: now.y - by.y))
            }
            guard case .handle(i, let from) = held else { return }
            move(i, x: from.x + by.x, y: from.y + by.y)
        }
    }

    private func shapeDrag(_ scale: CGFloat) -> some Gesture {
        drag.onChanged { v in
            let by = Self.moved(v, scale)
            if held == nil {
                held = .shape(
                    from: model.corners.map { ScanPoint(x: $0.x - by.x, y: $0.y - by.y) })
            }
            guard case .shape(let from) = held else { return }
            model.corners = ScanCorners.movedTogether(
                from, by: by, width: picture.width, height: picture.height)
        }
    }

    private var drag: GestureStateGesture<DragGesture, Bool> {
        DragGesture(minimumDistance: 0, coordinateSpace: .named("picture"))
            .updating($touching) { _, on, _ in on = true }
    }

    private static func moved(_ v: DragGesture.Value, _ scale: CGFloat) -> ScanPoint {
        ScanPoint(x: v.translation.width / scale, y: v.translation.height / scale)
    }

    private func move(_ i: Int, x: Double, y: Double) {
        model.corners[i] = ScanPoint(x: x, y: y)
        model.corners = ScanCorners.keptInside(
            model.corners, width: picture.width, height: picture.height)
    }

    private func nudge(_ i: Int, _ dx: Double, _ dy: Double) {
        let step = Double(max(picture.width, picture.height)) / 100
        move(i, x: model.corners[i].x + dx * step, y: model.corners[i].y + dy * step)
    }

    private func percent(_ v: Double, _ of: Int) -> String {
        "\(Int((v / Double(max(1, of)) * 100).rounded()))%"
    }

    // MARK: - Magnifier

    private func lens(at point: CGPoint, outline: Path, size: CGSize, room: CGSize) -> some View {
        let r = Self.lens / 2
        // Above the finger, or beside it near the top, where there's no room above.
        let above = point.y - r - 44
        let high = above > r - (room.height - size.height) / 2 - 40
        let center = CGPoint(
            x: high
                ? min(max(point.x, r), max(r, size.width - r))
                : point.x < size.width / 2 ? point.x + r + 44 : point.x - r - 44,
            y: high ? above : point.y + r / 2)
        return Canvas { context, _ in
            let z = Self.zoom
            context.draw(
                Image(decorative: picture.image, scale: 1),
                in: CGRect(
                    x: r - point.x * z, y: r - point.y * z, width: size.width * z,
                    height: size.height * z))
            // The lines meet in the middle: the corner itself.
            let lines = outline.applying(
                CGAffineTransform(translationX: r - point.x * z, y: r - point.y * z)
                    .scaledBy(x: z, y: z))
            context.stroke(lines, with: .color(Color.ch(.background)), lineWidth: 4)
            context.stroke(lines, with: .color(Color.ch(.primary)), lineWidth: 2)
        }
        .frame(width: Self.lens, height: Self.lens)
        .background(Color.ch(.muted))
        .clipShape(Circle())
        .overlay(Circle().strokeBorder(Color.ch(.primary), lineWidth: 2))
        .position(center)
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }
}
