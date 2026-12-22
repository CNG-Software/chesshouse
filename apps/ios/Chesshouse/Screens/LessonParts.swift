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
        let rows = stride(from: 0, to: steps.count, by: 2).map {
            Array(steps[$0..<min($0 + 2, steps.count)])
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
// primary and the opponent's faint, upcoming ones a surface step.
struct PlyTicks: View {
    let steps: [Step]
    let upTo: Int
    let side: Side
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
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
        .accessibilityElement()
        .accessibilityLabel("Move \(upTo) of \(steps.count)")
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
