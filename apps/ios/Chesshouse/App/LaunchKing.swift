// The cold-start moment: the native launch screen is plain LaunchBackground, then the brass
// king draws itself stroke by stroke, lifts a touch and fades into the app. Once per process
// launch, and skipped entirely with Reduce Motion. The mark is lucide's ChessKing (ISC), the
// same four paths as apps/web/lib/king-paths.ts, hand-translated from the SVG path data.
import SwiftUI

struct LaunchKing: View {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var visible = !LaunchKing.played
    @State private var drawn = [CGFloat](repeating: 0, count: KingShape.parts)
    @State private var lifted = false
    @State private var faded = false

    private static let size: CGFloat = 88

    // Once per process: a scene rebuilt later (a new window) doesn't replay it.
    @MainActor private static var played = false

    var body: some View {
        if visible && !reduceMotion {
            ZStack {
                Color("LaunchBackground")
                ZStack {
                    ForEach(0..<KingShape.parts, id: \.self) { i in
                        KingShape(part: i)
                            .trim(from: 0, to: drawn[i])
                            .stroke(
                                Color.ch(.primary),
                                style: StrokeStyle(
                                    lineWidth: 2 * Self.size / 24, lineCap: .round,
                                    lineJoin: .round))
                    }
                }
                .frame(width: Self.size, height: Self.size)
                .offset(y: lifted ? -4 : 0)
            }
            .ignoresSafeArea()
            // The dark theme's brass whatever the appearance: the launch background is the
            // dark background, so the stroke resolves the primary token in Dark.
            .environment(\.colorScheme, .dark)
            .opacity(faded ? 0 : 1)
            .allowsHitTesting(false)
            .accessibilityHidden(true)
            .task { await play() }
        }
    }

    private func play() async {
        Self.played = true
        // Strokes start 80ms apart and take 550ms each; the lift at 650ms, the fade from 950ms.
        for i in 0..<KingShape.parts {
            withAnimation(.easeInOut(duration: 0.55).delay(Double(i) * 0.08)) { drawn[i] = 1 }
        }
        withAnimation(.easeOut(duration: 0.3).delay(0.65)) { lifted = true }
        withAnimation(.easeIn(duration: 0.25).delay(0.95)) { faded = true }
        try? await Task.sleep(for: .milliseconds(1250))
        visible = false
    }
}

// One of the king's four strokes, in lucide's 24-unit box, scaled to the frame.
struct KingShape: Shape {
    static let parts = 4
    let part: Int

    func path(in rect: CGRect) -> Path {
        var p = Path()
        func pt(_ x: CGFloat, _ y: CGFloat) -> CGPoint { CGPoint(x: x, y: y) }
        switch part {
        case 0:
            // "M4 20a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v1a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1z":
            // the base, a bar with 2-unit top corners and 1-unit bottom corners.
            p.move(to: pt(4, 20))
            p.addArc(tangent1End: pt(4, 18), tangent2End: pt(6, 18), radius: 2)
            p.addLine(to: pt(18, 18))
            p.addArc(tangent1End: pt(20, 18), tangent2End: pt(20, 20), radius: 2)
            p.addLine(to: pt(20, 21))
            p.addArc(tangent1End: pt(20, 22), tangent2End: pt(19, 22), radius: 1)
            p.addLine(to: pt(5, 22))
            p.addArc(tangent1End: pt(4, 22), tangent2End: pt(4, 21), radius: 1)
            p.closeSubpath()
        case 1:
            // "m6.7 18-1-1C4.35 15.682 3 14.09 3 12a5 5 0 0 1 4.95-5c1.584 0 2.7.455 4.05 1.818
            // C13.35 7.455 14.466 7 16.05 7A5 5 0 0 1 21 12c0 2.082-1.359 3.673-2.7 5l-1 1":
            // the crown's two lobes. The 5-unit arcs are quarter circles, drawn by tangents.
            p.move(to: pt(6.7, 18))
            p.addLine(to: pt(5.7, 17))
            p.addCurve(to: pt(3, 12), control1: pt(4.35, 15.682), control2: pt(3, 14.09))
            p.addArc(tangent1End: pt(3, 7), tangent2End: pt(8, 7), radius: 5)
            p.addCurve(to: pt(12, 8.818), control1: pt(9.534, 7), control2: pt(10.65, 7.455))
            p.addCurve(to: pt(16.05, 7), control1: pt(13.35, 7.455), control2: pt(14.466, 7))
            p.addArc(tangent1End: pt(21, 7), tangent2End: pt(21, 12), radius: 5)
            p.addCurve(to: pt(18.3, 17), control1: pt(21, 14.082), control2: pt(19.641, 15.673))
            p.addLine(to: pt(17.3, 18))
        case 2:
            // "M10 4h4": the cross's bar.
            p.move(to: pt(10, 4))
            p.addLine(to: pt(14, 4))
        default:
            // "M12 2v6.818": the cross's upright, down into the crown.
            p.move(to: pt(12, 2))
            p.addLine(to: pt(12, 8.818))
        }
        let s = min(rect.width, rect.height) / 24
        return p.applying(
            CGAffineTransform(translationX: rect.minX, y: rect.minY).scaledBy(x: s, y: s))
    }
}
