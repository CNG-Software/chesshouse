// The Analysis tab (the site's /analysis): a free board that starts from the usual position, a
// scanned diagram or one set up by hand. Both sides move on it, and the text under it names the
// opening, lists the moves with a place in them, and points to our lessons and to the named moves
// from here. There is no engine and no evaluation.
import SwiftUI

struct AnalysisView: View {
    @Bindable private var model = AnalysisModel.shared
    @Environment(\.dynamicTypeSize) private var typeSize
    // The room kept under the board so that it, its controls and the entry buttons fit one
    // screen: two rows of 50pt and the gaps.
    @ScaledMetric(relativeTo: .body) private var belowBoard: CGFloat = 146

    var body: some View {
        // The reader is inside the bars, so its height is what the screen really shows.
        GeometryReader { geo in
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    BoardView(
                        fen: model.fen, orientation: model.orientation,
                        interaction: .play(legal: model.legal, onMove: play),
                        lastMove: model.line.at > 0 ? model.line.moves[model.line.at - 1].uci : nil
                    )
                    .frame(
                        maxWidth: LessonBoard.maxSide(viewport: geo.size.height, below: belowBoard)
                    )
                    .frame(maxWidth: .infinity)
                    controls
                    entries
                    AnalysisText(model: model) {
                        model.step(to: $0)
                    } onPlay: {
                        _ = play($0)
                    }
                    .padding(.top, 6)
                }
                .padding(.horizontal, 16)
                .padding(.top, 4)
                .padding(.bottom, 24)
            }
        }
        .background(Color.ch(.background))
        .navigationTitle("Analysis")
        .navigationBarTitleDisplayMode(.inline)
        .profileToolbar()
        .onChange(of: model.line.at) { _, _ in Announce.say(speech) }
        .fullScreenCover(item: $model.setup) { ScanFlowView(kind: $0) }
    }

    private func play(_ uci: String) -> Bool {
        guard model.play(uci) else { return false }
        Haptics.play(.move)
        return true
    }

    // What VoiceOver says after a move or a step: "2... Nc6", and how it ended.
    private var speech: String {
        let at = model.line.at
        let move =
            at > 0
            ? "\(model.number(at - 1))\(model.line.moves[at - 1].san)"
            : model.usualStart ? "The starting position" : "The diagram"
        return [move, model.end?.words].compactMap { $0 }.joined(separator: ". ")
    }

    // MARK: - Under the board

    private var controls: some View {
        HStack(spacing: 12) {
            control("chevron.left", "Previous move", disabled: model.line.at == 0) {
                step(model.line.at - 1)
            }
            Button {
                step(model.line.at + 1)
            } label: {
                Image(systemName: "chevron.right")
                    .font(.system(size: 18, weight: .semibold))
                    .foregroundStyle(Color.ch(.primaryForeground))
                    .frame(width: 30, height: 30)
            }
            .buttonStyle(.glassProminent)
            .buttonBorderShape(.circle)
            .controlSize(.large)
            .disabled(model.line.at == model.line.moves.count)
            .accessibilityLabel("Next move")
            control("arrow.up.arrow.down", "Flip board", disabled: false) {
                model.orientation = model.orientation == .white ? .black : .white
            }
            control("arrow.counterclockwise", "Start over", disabled: model.fresh) {
                model.startOver()
            }
        }
        .frame(maxWidth: .infinity)
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Board controls")
    }

    private func step(_ to: Int) {
        Haptics.play(.move)
        model.step(to: to)
    }

    private func control(
        _ icon: String, _ label: String, disabled: Bool, action: @escaping () -> Void
    ) -> some View {
        Button(action: action) {
            Image(systemName: icon)
                .font(.system(size: 16, weight: .semibold))
                .frame(width: 30, height: 30)
        }
        .buttonStyle(.glass)
        .buttonBorderShape(.circle)
        .controlSize(.large)
        .disabled(disabled)
        .accessibilityLabel(label)
        // Press and hold shows the words, for anyone the icon alone doesn't tell enough.
        .accessibilityShowsLargeContentViewer { Label(label, systemImage: icon) }
    }

    private var entries: some View {
        let row =
            typeSize.isAccessibilitySize
            ? AnyLayout(VStackLayout(spacing: 10)) : AnyLayout(HStackLayout(spacing: 10))
        return row {
            entry("Scan a diagram", .scan).buttonStyle(FillActionStyle(primary: true))
            entry("Set up a position", .byHand).buttonStyle(FillActionStyle(primary: false))
        }
    }

    private func entry(_ title: String, _ setup: AnalysisSetup) -> some View {
        Button(title) { model.setup = setup }
            .accessibilityIdentifier("analysis-\(setup.rawValue)")
    }
}

// The app's action buttons side by side, each filling its share of the row; the words shrink a
// little rather than wrap on the narrowest phones.
struct FillActionStyle: ButtonStyle {
    let primary: Bool
    @Environment(\.isEnabled) private var isEnabled
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.ui(16, relativeTo: .body, weight: primary ? .semibold : .medium))
            .lineLimit(1)
            .minimumScaleFactor(0.8)
            .foregroundStyle(Color.ch(primary ? .primaryForeground : .foreground))
            .padding(.horizontal, 12)
            .frame(maxWidth: .infinity, minHeight: 46)
            .background(
                primary
                    ? Color.ch(.primary)
                    : configuration.isPressed ? Color.ch(.secondary) : Color.ch(.muted),
                in: Capsule()
            )
            .contentShape(Capsule())
            .opacity(isEnabled ? (configuration.isPressed && primary ? 0.85 : 1) : 0.5)
            .scaleEffect(configuration.isPressed && !reduceMotion ? 0.97 : 1)
    }
}

extension PositionEnd {
    var words: String {
        switch self {
        case .checkmate: "Checkmate"
        case .stalemate: "Stalemate"
        }
    }
}
