// Figurine notation, as chess books print moves: ♘f3 instead of Nf3 (the site's
// components/figurine.tsx). The piece is drawn from the Classic set whatever set the board uses,
// since figurines are typography. It renders as a template image, so it is a solid silhouette in
// the text colour, inline with the surrounding Text. VoiceOver reads plain SAN.
import SwiftUI
import UIKit

// Builds figurine Text for one glyph size. Views get the size from FigurineText (which scales
// it with Dynamic Type) and compose the pieces into their own Text.
@MainActor
struct Figurine {
    let glyph: CGFloat  // the piece's height in points, about 1.1em of the text it sits in

    // One move: "♘f3". Castling and pawn moves are plain text.
    func move(_ san: String) -> Text {
        guard let first = san.first, "KQRBN".contains(first),
            let image = Self.image(piece: "w\(first)", size: glyph)
        else { return Text(verbatim: san) }
        // The site sets the figurine 0.18em below the baseline so it sits with lowercase text.
        let piece = Text(Image(uiImage: image)).baselineOffset(-glyph * 0.16)
        return Text("\(piece)\(Text(verbatim: String(san.dropFirst())))")
    }

    // "1. e4 e5 2. ♘f3 ♘c6": move numbers in `numberColor`; when `side` is given, that side's
    // moves are in `sideColor` (the learner's own moves are primary).
    func line(
        _ sans: [String], numberColor: Color = Color.ch(.mutedForeground), side: Side? = nil,
        sideColor: Color = Color.ch(.primary)
    ) -> Text {
        var text = Text(verbatim: "")
        for (i, san) in sans.enumerated() {
            if i % 2 == 0 {
                let number = Text(verbatim: "\(i / 2 + 1). ").foregroundStyle(numberColor)
                text = Text("\(text)\(number)")
            }
            var m = move(san)
            if let side, (i % 2 == 0) == (side == .white) { m = m.foregroundStyle(sideColor) }
            let gap = Text(verbatim: i < sans.count - 1 ? " " : "")
            text = Text("\(text)\(m)\(gap)")
        }
        return text
    }

    // "9..." for Black's ninth move, "12." for White's twelfth; `index` is into line.steps.
    static func number(index: Int) -> String {
        "\(index / 2 + 1).\(index % 2 == 1 ? ".." : "")"
    }

    // Plain SAN for VoiceOver: "1. e4 e5 2. Nf3".
    static func spoken(_ sans: [String]) -> String {
        sans.enumerated().map { i, san in i % 2 == 0 ? "\(i / 2 + 1). \(san)" : san }
            .joined(separator: " ")
    }

    // The Classic piece drawn at `size` points as a template (alpha-only) image. The SVGs have
    // white bodies and black outlines; as a template every opaque pixel takes the text colour,
    // which is the solid silhouette the site draws.
    private static var cache: [String: UIImage] = [:]
    private static func image(piece: String, size: CGFloat) -> UIImage? {
        let px = (size * 2).rounded() / 2
        let key = "\(piece)@\(px)"
        if let hit = cache[key] { return hit }
        guard
            let source = UIImage(
                named: PieceSets.imageName(set: "classic", piece: piece), in: .main, with: nil)
        else { return nil }
        let format = UIGraphicsImageRendererFormat.preferred()
        format.opaque = false
        let drawn = UIGraphicsImageRenderer(size: CGSize(width: px, height: px), format: format)
            .image { _ in source.draw(in: CGRect(x: 0, y: 0, width: px, height: px)) }
            .withRenderingMode(.alwaysTemplate)
        cache[key] = drawn
        return drawn
    }
}

// Hands its content a Figurine sized for `size`-point text, scaled with Dynamic Type.
struct FigurineText: View {
    private let content: (Figurine) -> Text
    @ScaledMetric private var scaled: CGFloat

    init(
        size: CGFloat, relativeTo style: Font.TextStyle = .body,
        _ content: @escaping (Figurine) -> Text
    ) {
        self.content = content
        _scaled = ScaledMetric(wrappedValue: size, relativeTo: style)
    }

    var body: some View { content(Figurine(glyph: scaled * 1.1)) }
}

// One move in figurine notation. Set the font and colour from outside, as for Text; pass the
// font's point size so the figurine matches it.
struct Move: View {
    let san: String
    var size: CGFloat = 17
    var relativeTo: Font.TextStyle = .body

    var body: some View {
        FigurineText(size: size, relativeTo: relativeTo) { $0.move(san) }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(san)
    }
}

// A run of moves with their numbers, "1. e4 e5 2. ♘f3".
struct MoveLine: View {
    let sans: [String]
    var size: CGFloat = 15
    var relativeTo: Font.TextStyle = .subheadline
    var side: Side? = nil  // colour this side's moves primary

    var body: some View {
        FigurineText(size: size, relativeTo: relativeTo) { $0.line(sans, side: side) }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(Figurine.spoken(sans))
    }
}
