// The card shared after a perfect drill: the final position on the learner's own board and
// pieces, "The Italian Game" over "Main line, played from memory", and the Chesshouse mark.
// Flat like the rest of the app: the background token with a hairline border, and only the
// board casts a shadow. ImageRenderer draws it at the screen's scale in the current appearance,
// and the result's Share button sends it with a link to the line's page on the site.
import SwiftUI

struct ShareCard: View {
    let openingName: String
    let lineName: String
    let fen: String
    let lastMove: String?
    let orientation: Side

    static let width: CGFloat = 360
    private static let padding: CGFloat = 24

    var body: some View {
        VStack(alignment: .leading, spacing: 20) {
            let board = Self.width - 2 * Self.padding
            BoardView(fen: fen, orientation: orientation, lastMove: lastMove)
                .frame(width: board, height: board)
            VStack(alignment: .leading, spacing: 4) {
                Text(openingName)
                    .font(.display(30, weight: .medium))
                    .foregroundStyle(Color.ch(.foreground))
                    .fixedSize(horizontal: false, vertical: true)
                Text("\(lineName), played from memory")
                    .font(.ui(16))
                    .foregroundStyle(Color.ch(.mutedForeground))
                    .fixedSize(horizontal: false, vertical: true)
            }
            HStack(spacing: 8) {
                ZStack {
                    ForEach(0..<KingShape.parts, id: \.self) { i in
                        KingShape(part: i)
                            .stroke(
                                Color.ch(.primary),
                                style: StrokeStyle(
                                    lineWidth: 2 * 18 / 24, lineCap: .round, lineJoin: .round))
                    }
                }
                .frame(width: 18, height: 18)
                Text("Chesshouse")
                    .font(.display(18, weight: .medium))
                    .foregroundStyle(Color.ch(.foreground))
            }
        }
        .padding(Self.padding)
        .frame(width: Self.width, alignment: .leading)
        .background(Color.ch(.background))
        .overlay(Rectangle().strokeBorder(Color.ch(.border), lineWidth: 1))
    }

    // The card as an image, in the given appearance and at the given scale. Type is drawn at
    // the default size whatever the Dynamic Type setting, so the card's layout stays fixed.
    @MainActor func image(scheme: ColorScheme, scale: CGFloat) -> Image? {
        let renderer = ImageRenderer(
            content: environment(\.colorScheme, scheme).environment(\.dynamicTypeSize, .large))
        renderer.scale = scale
        return renderer.uiImage.map { Image(uiImage: $0) }
    }
}

// The perfect drill's Share button: the card, plus a link to the line's drill page.
struct ShareDrillButton: View {
    let card: ShareCard
    let url: URL
    @Environment(\.colorScheme) private var colorScheme
    @Environment(\.displayScale) private var displayScale
    @State private var image: Image?

    var body: some View {
        Group {
            if let image {
                ShareLink(
                    item: image,
                    subject: Text(card.openingName),
                    message: Text(
                        "\(card.openingName), \(card.lineName), played from memory. \(url.absoluteString)"
                    ),
                    preview: SharePreview("\(card.openingName), \(card.lineName)", image: image)
                ) {
                    Label("Share", systemImage: "square.and.arrow.up")
                }
                .buttonStyle(.secondaryAction)
                .accessibilityIdentifier("drill-share")
            } else {
                // A moment while the card is drawn; the same button, not yet enabled.
                Button {
                } label: {
                    Label("Share", systemImage: "square.and.arrow.up")
                }
                .buttonStyle(.secondaryAction)
                .disabled(true)
            }
        }
        // Drawn again if the appearance changes while the result is showing.
        .task(id: colorScheme) {
            image = card.image(scheme: colorScheme, scale: displayScale)
        }
    }
}
