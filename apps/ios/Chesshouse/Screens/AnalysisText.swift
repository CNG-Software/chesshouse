// The text under the analysis board (the site's analysis-text.tsx): the deepest opening name
// along the moves on the board (matched by position, so transpositions count; nothing when there
// is none, as from most diagrams), how it ended, the moves, the lessons that teach this position,
// and the legal moves from here that lead to a named one.
import SwiftUI

struct AnalysisText: View {
    let model: AnalysisModel
    let onStep: (Int) -> Void
    let onPlay: (String) -> Void
    @ScaledMetric(relativeTo: .body) private var sanWidth: CGFloat = 58

    var body: some View {
        VStack(alignment: .leading, spacing: 20) {
            heading
            if !model.line.moves.isEmpty { moves }
            if let facts = model.facts {
                if !facts.lessons.isEmpty { lessons(facts.lessons) }
                if !facts.moves.isEmpty { named(facts) }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    // MARK: - Name

    @ViewBuilder private var heading: some View {
        let opening = model.facts?.opening
        let title =
            opening?.name
            ?? (model.usualStart && model.line.at == 0 ? "The starting position" : nil)
        if title != nil || model.end != nil {
            VStack(alignment: .leading, spacing: 4) {
                if let title {
                    Text(above(opening?.at))
                        .font(.ui(15, relativeTo: .subheadline))
                        .foregroundStyle(Color.ch(.mutedForeground))
                    Text(title)
                        .font(.display(26, relativeTo: .title2, weight: .medium))
                        .foregroundStyle(Color.ch(.foreground))
                        .fixedSize(horizontal: false, vertical: true)
                        .accessibilityAddTraits(.isHeader)
                }
                if let end = model.end {
                    Text(end.words)
                        .font(.prose(20))
                        .foregroundStyle(Color.ch(.foreground))
                        .accessibilityIdentifier("analysis-end")
                }
            }
        }
    }

    private func above(_ namedAt: Int?) -> String {
        guard let namedAt else { return "Make a move for either side" }
        if namedAt == model.line.at { return "Named position" }
        if namedAt == 0 { return "Named at the start" }
        return "Named at move \((namedAt - 1 + (model.blackFirst ? 1 : 0)) / 2 + 1)"
    }

    // MARK: - Moves

    private var moves: some View {
        VStack(alignment: .leading, spacing: 4) {
            LessonCard {
                AnalysisMoveList(line: model.line, blackFirst: model.blackFirst, onJump: onStep)
            }
            if !model.usualStart {
                Button {
                    onStep(0)
                } label: {
                    Text("Back to the diagram")
                        .font(.ui(16, relativeTo: .body, weight: .medium))
                        .foregroundStyle(
                            Color.ch(model.line.at == 0 ? .faintForeground : .primary)
                        )
                        .frame(minHeight: 44)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .disabled(model.line.at == 0)
            }
        }
    }

    // MARK: - Lessons and named moves

    private func lessons(_ hits: [AnalysisFacts.LessonHit]) -> some View {
        HStack(alignment: .top, spacing: 14) {
            Rectangle().fill(Color.ch(.primary)).frame(width: 2)
            VStack(alignment: .leading, spacing: 2) {
                Text("Taught in these lessons")
                    .font(.ui(15, relativeTo: .subheadline))
                    .foregroundStyle(Color.ch(.mutedForeground))
                    .accessibilityAddTraits(.isHeader)
                ForEach(hits) { hit in
                    NavigationLink(value: Route.learn(hit.key)) {
                        Text(hit.label)
                            .font(.prose(18))
                            .foregroundStyle(Color.ch(.primary))
                            .multilineTextAlignment(.leading)
                            .fixedSize(horizontal: false, vertical: true)
                            .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                            .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                }
            }
        }
        .fixedSize(horizontal: false, vertical: true)
    }

    private func named(_ facts: AnalysisFacts) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Named moves from here").sectionTitle().accessibilityAddTraits(.isHeader)
            VStack(spacing: 0) {
                ForEach(Array(facts.moves.enumerated()), id: \.element.id) { i, m in
                    if i > 0 { Divider().overlay(Color.ch(.border)) }
                    Button {
                        // The names of the last position stay up while this one's are looked
                        // up; a tap on them then would play a move of another position.
                        if facts.fen == model.fen { onPlay(m.uci) }
                    } label: {
                        HStack(alignment: .firstTextBaseline, spacing: 12) {
                            Move(san: m.san, size: 18)
                                .font(.prose(18))
                                .foregroundStyle(Color.ch(.primary))
                                .frame(minWidth: sanWidth, alignment: .leading)
                            Text(m.name)
                                .font(.ui(16, relativeTo: .callout))
                                .foregroundStyle(Color.ch(.foreground))
                                .multilineTextAlignment(.leading)
                                .fixedSize(horizontal: false, vertical: true)
                        }
                        .padding(.horizontal, 14)
                        .padding(.vertical, 8)
                        .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("\(m.san), \(m.name)")
                }
            }
            .background(Color.ch(.card), in: RoundedRectangle(cornerRadius: 14))
            .overlay(RoundedRectangle(cornerRadius: 14).stroke(Color.ch(.border), lineWidth: 1))
        }
    }
}

// The line in numbered pairs, each move a button to its position: the one on the board marked,
// those still ahead faint. When Black moves first the first pair opens with "...".
private struct AnalysisMoveList: View {
    let line: AnalysisLine
    let blackFirst: Bool
    let onJump: (Int) -> Void
    // Room for "100." at the text size in use.
    @ScaledMetric(relativeTo: .subheadline) private var numberWidth: CGFloat = 34

    var body: some View {
        let gap = blackFirst ? 1 : 0
        let cells = line.moves.count + gap
        LazyVGrid(
            columns: [
                GridItem(.fixed(numberWidth), spacing: 6, alignment: .trailing),
                GridItem(.flexible(), spacing: 6), GridItem(.flexible(), spacing: 6),
            ],
            alignment: .leading, spacing: 2
        ) {
            ForEach(Array(stride(from: 0, to: cells, by: 2)), id: \.self) { c in
                Text("\(c / 2 + 1).")
                    .font(.ui(14, relativeTo: .subheadline).monospacedDigit())
                    .foregroundStyle(Color.ch(.mutedForeground))
                    .accessibilityHidden(true)
                if c < gap { ellipsis } else { cell(c - gap, number: c) }
                if c + 1 < cells {
                    cell(c + 1 - gap, number: c + 1)
                } else {
                    Color.clear.frame(height: 1)
                }
            }
        }
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Moves")
    }

    private var ellipsis: some View {
        Text("...")
            .font(.prose(17))
            .foregroundStyle(Color.ch(.mutedForeground))
            .padding(.horizontal, 8)
            .accessibilityHidden(true)
    }

    private func cell(_ i: Int, number: Int) -> some View {
        let current = i + 1 == line.at
        return Button {
            onJump(i + 1)
        } label: {
            Move(san: line.moves[i].san, size: 17)
                .font(.prose(17))
                .foregroundStyle(Color.ch(i < line.at ? .foreground : .faintForeground))
                .padding(.horizontal, 8)
                .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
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
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel("\(Figurine.number(index: number))\(line.moves[i].san)")
        .accessibilityAddTraits(current ? .isSelected : [])
    }
}
