// Parts shared by Learn and Drill (the site's components/lesson/move-list.tsx and
// ply-ticks.tsx): the move list and the progress ticks.
import SwiftUI

// Moves in numbered pairs. `upTo` = how many plies are on the board; the learner's own moves are
// primary, moves still to come faint. With `onJump` the moves are buttons (Learn).
struct MoveListView: View {
    let steps: [Step]
    let upTo: Int
    let side: Side
    var hideFuture = false
    var onJump: ((Int) -> Void)? = nil

    var body: some View {
        // Hidden future moves draw no rows either, so the row count can't give away the line's
        // length (or, in the repertoire drill, a switch to a longer line).
        let shown = hideFuture ? min(steps.count, max(upTo, 1)) : steps.count
        let rows = stride(from: 0, to: shown, by: 2).map {
            Array(steps[$0..<min($0 + 2, shown)])
        }
        Grid(alignment: .leading, horizontalSpacing: 6, verticalSpacing: 2) {
            ForEach(Array(rows.enumerated()), id: \.offset) { r, pair in
                GridRow {
                    Text("\(r + 1).")
                        .font(.ui(14, relativeTo: .subheadline).monospacedDigit())
                        .foregroundStyle(Color.ch(.mutedForeground))
                        .gridColumnAlignment(.trailing)
                        .frame(minWidth: 28, alignment: .trailing)
                        .accessibilityHidden(true)
                    ForEach(pair, id: \.ply) { s in cell(s) }
                    if pair.count == 1 { Color.clear.frame(height: 1) }
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    @ViewBuilder private func cell(_ s: Step) -> some View {
        let played = s.ply <= upTo
        let current = s.ply == upTo
        if hideFuture && !played {
            Color.clear.frame(height: 1).frame(maxWidth: .infinity)
        } else {
            let color: Color =
                !played
                ? Color.ch(.faintForeground)
                : s.color == side ? Color.ch(.primary) : Color.ch(.foreground)
            let label = Move(san: s.san, size: 17, relativeTo: .body)
                .font(.prose(17, relativeTo: .body))
                .foregroundStyle(color)
                .padding(.horizontal, 8)
                .frame(maxWidth: .infinity, minHeight: 34, alignment: .leading)
                .background(
                    current ? Color.ch(.secondary) : Color.clear,
                    in: RoundedRectangle(cornerRadius: 6)
                )
                .overlay {
                    if current {
                        RoundedRectangle(cornerRadius: 6)
                            .stroke(Color.ch(.primary).opacity(0.6), lineWidth: 1)
                    }
                }
            if let onJump {
                Button {
                    onJump(s.ply)
                } label: {
                    label.contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel("\(Figurine.number(index: s.ply - 1))\(s.san)")
                .accessibilityAddTraits(current ? .isSelected : [])
            } else {
                label.accessibilityLabel("\(Figurine.number(index: s.ply - 1))\(s.san)")
            }
        }
    }
}

// Progress through a line as one tick per move: played ticks filled, the learner's own moves
// primary and the opponent's faint, upcoming ones a surface step. With `onScrub` (Learn) a drag
// across the ticks moves through the line: the hit area grows to 44pt without changing the
// layout, and VoiceOver adjusts it (swipe up or down for the next or previous move).
struct PlyTicks: View {
    let steps: [Step]
    let upTo: Int
    let side: Side
    var onScrub: ((Int) -> Void)? = nil
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var width: CGFloat = 0
    @State private var scrubbing: Bool?  // nil until a drag shows its direction

    // The extra touch area above and below the 8pt ticks: 8 + 2 × 18 = 44pt.
    private static let reach: CGFloat = 18

    var body: some View {
        if let onScrub {
            ticks
                .onGeometryChange(for: CGFloat.self) {
                    $0.size.width
                } action: {
                    width = $0
                }
                .padding(.vertical, Self.reach)
                .contentShape(Rectangle())
                // A tap jumps to that move. A drag scrubs only once it's clearly sideways, and
                // runs alongside the scroll view, so a vertical scroll that starts on the ticks
                // still scrolls.
                .onTapGesture { loc in onScrub(ply(at: loc.x)) }
                .simultaneousGesture(
                    DragGesture(minimumDistance: 4)
                        .onChanged { v in
                            if scrubbing == nil {
                                scrubbing = abs(v.translation.width) > abs(v.translation.height)
                            }
                            guard scrubbing == true else { return }
                            let p = ply(at: v.location.x)
                            if p != upTo { onScrub(p) }
                        }
                        .onEnded { _ in scrubbing = nil }
                )
                .padding(.vertical, -Self.reach)
                .accessibilityElement()
                .accessibilityLabel("Moves")
                .accessibilityValue("Move \(upTo) of \(steps.count)")
                .accessibilityAdjustableAction { direction in
                    switch direction {
                    case .increment: if upTo < steps.count { onScrub(upTo + 1) }
                    case .decrement: if upTo > 0 { onScrub(upTo - 1) }
                    @unknown default: break
                    }
                }
        } else {
            ticks
                .accessibilityElement()
                .accessibilityLabel("Move \(upTo) of \(steps.count)")
        }
    }

    // A touch inside the nth tick shows the line up to and including it; the far left is the
    // start.
    private func ply(at x: CGFloat) -> Int {
        guard width > 0 else { return upTo }
        let p = Int((x / width * CGFloat(steps.count)).rounded(.up))
        return max(0, min(steps.count, p))
    }

    private var ticks: some View {
        HStack(spacing: 3) {
            ForEach(steps, id: \.ply) { s in
                RoundedRectangle(cornerRadius: 2)
                    .fill(
                        s.ply > upTo
                            ? Color.ch(.secondary)
                            : s.color == side ? Color.ch(.primary) : Color.ch(.faintForeground)
                    )
                    .overlay {
                        if s.ply > upTo {
                            RoundedRectangle(cornerRadius: 2).stroke(
                                Color.ch(.border), lineWidth: 1)
                        }
                    }
                    .frame(height: 8)
            }
        }
        .animation(reduceMotion ? nil : .easeOut(duration: 0.3), value: upTo)
    }
}

// The lesson board's size on short screens (the web's `lesson-board`): at most 560pt, and on a
// compact height (an iPhone SE, or large Dynamic Type) small enough that the board, its
// controls and the first lines of the explanation fit one screen, but never under 256pt.
// `below` is the room kept under the board, scaled with Dynamic Type by the caller.
enum LessonBoard {
    static func maxSide(viewport: CGFloat, below: CGFloat) -> CGFloat {
        guard viewport > 0 else { return 560 }
        return min(560, max(256, viewport - below))
    }
}

// The height a lesson screen's scroll view shows, between the bars.
extension View {
    func onViewportHeight(_ action: @escaping (CGFloat) -> Void) -> some View {
        onGeometryChange(for: CGFloat.self) {
            $0.size.height - $0.safeAreaInsets.top - $0.safeAreaInsets.bottom
        } action: {
            action($0)
        }
    }
}

// The card the move list sits in.
struct LessonCard<Content: View>: View {
    @ViewBuilder let content: () -> Content
    var body: some View {
        content()
            .padding(12)
            .background(Color.ch(.card), in: RoundedRectangle(cornerRadius: 14))
            .overlay(RoundedRectangle(cornerRadius: 14).stroke(Color.ch(.border), lineWidth: 1))
    }
}
