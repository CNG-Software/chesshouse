// The board's plain data: square maths, FEN piece placement and the board's fixed colours.
// No chess rules live here (CONTRACT.md "Ground rules"): legality always comes from the
// content build's `legal` list. Reading a FEN's placement and naming squares is all we need.
import SwiftUI

// What the learner may do on a board. `onMove` gets a UCI move ("e2e4", "e7e8q") that is in
// `legal`, and returns whether the screen accepted it (a refused move snaps back).
enum BoardInteraction {
    case none
    case play(legal: [String], onMove: (String) -> Bool)
}

// A drill's feedback on one square: a brief green (good) or red (bad) tint. A new `id` restarts
// the flash, so the same square can flash twice in a row. The board fades it out itself.
struct BoardFlash: Equatable {
    let square: String
    let good: Bool
    let id: Int

    init(square: String, good: Bool, id: Int) {
        self.square = square
        self.good = good
        self.id = id
    }

    // A fresh id each time, for screens that don't keep a counter.
    init(square: String, good: Bool) {
        BoardFlash.counter += 1
        self.init(square: square, good: good, id: BoardFlash.counter)
    }

    nonisolated(unsafe) private static var counter = 0
}

// Squares by name ("e4") and their place on screen. x and y are screen cells, 0...7 from the
// top-left, which depend on whose side is at the bottom.
enum Squares {
    static let files: [Character] = Array("abcdefgh")

    static func name(file: Int, rank: Int) -> String { "\(files[file])\(rank)" }

    // file 0...7, rank 1...8
    static func parse(_ square: String) -> (file: Int, rank: Int)? {
        guard square.count == 2, let f = square.first, let fileIndex = files.firstIndex(of: f),
            let rank = Int(String(square.last!)), (1...8).contains(rank)
        else { return nil }
        return (fileIndex, rank)
    }

    static func cell(_ square: String, _ orientation: Side) -> (x: Int, y: Int)? {
        guard let (f, r) = parse(square) else { return nil }
        return orientation == .white ? (f, 8 - r) : (7 - f, r - 1)
    }

    static func at(x: Int, y: Int, _ orientation: Side) -> String {
        orientation == .white ? name(file: x, rank: 8 - y) : name(file: 7 - x, rank: y + 1)
    }

    static func center(_ square: String, _ orientation: Side, size: CGFloat) -> CGPoint {
        guard let c = cell(square, orientation) else { return .zero }
        return CGPoint(x: (CGFloat(c.x) + 0.5) * size, y: (CGFloat(c.y) + 0.5) * size)
    }

    // The square under a point of a board `side` points wide, or nil off the board.
    static func at(point p: CGPoint, side: CGFloat, _ orientation: Side) -> String? {
        guard side > 0, p.x >= 0, p.y >= 0, p.x < side, p.y < side else { return nil }
        let size = side / 8
        return at(x: Int(p.x / size), y: Int(p.y / size), orientation)
    }

    // Light squares: a8 (top-left for White) and h1 (top-left for Black) are both light.
    static func isLight(x: Int, y: Int) -> Bool { (x + y) % 2 == 0 }
}

// A FEN's piece placement: square -> piece key ("wN", "bP"), the keys of the piece-set assets.
enum Placement {
    static func parse(_ fen: String) -> [String: String] {
        var out: [String: String] = [:]
        let board = fen.split(separator: " ").first ?? ""
        for (row, text) in board.split(separator: "/").prefix(8).enumerated() {
            var file = 0
            for ch in text {
                if let n = ch.wholeNumberValue {
                    file += n
                } else if file < 8 {
                    let color = ch.isUppercase ? "w" : "b"
                    out[Squares.name(file: file, rank: 8 - row)] = color + ch.uppercased()
                    file += 1
                }
            }
        }
        return out
    }

    static func count(_ fen: String) -> Int {
        (fen.split(separator: " ").first ?? "").filter(\.isLetter).count
    }

    // "white knight", for VoiceOver.
    static func spoken(_ piece: String) -> String {
        let color = piece.hasPrefix("w") ? "white" : "black"
        let names: [Character: String] = [
            "K": "king", "Q": "queen", "R": "rook", "B": "bishop", "N": "knight", "P": "pawn",
        ]
        return "\(color) \(names[piece.last ?? "P"] ?? "piece")"
    }
}

// The board's fixed colours, written in OKLCH exactly as components/board/board.tsx has them.
// G (our idea) and R (danger) never follow the board theme: their colour carries meaning.
enum BoardColors {
    static func arrow(_ c: ArrowColor, theme: BoardTheme) -> Color {
        switch c {
        case .Y: theme.highlight.color
        case .G: oklch(0.7, 0.16, 150, 0.88)
        case .R: oklch(0.6, 0.21, 25, 0.88)
        case .B: oklch(0.66, 0.13, 245, 0.88)
        }
    }

    // The board's drop shadow (--shadow-tint in globals.css, per appearance).
    static func shadow(_ scheme: ColorScheme) -> Color {
        scheme == .light ? oklch(0.3, 0.02, 255, 0.22) : oklch(0.1, 0.01, 60, 0.7)
    }

    // CSS oklch() -> sRGB, so these stay in the web's own numbers instead of retyped hex.
    static func oklch(_ l: Double, _ c: Double, _ h: Double, _ alpha: Double = 1) -> Color {
        let a = c * cos(h * .pi / 180)
        let b = c * sin(h * .pi / 180)
        let l1 = pow(l + 0.3963377774 * a + 0.2158037573 * b, 3)
        let m1 = pow(l - 0.1055613458 * a - 0.0638541728 * b, 3)
        let s1 = pow(l - 0.0894841775 * a - 1.2914855480 * b, 3)
        func gamma(_ x: Double) -> Double {
            let v = x <= 0.0031308 ? 12.92 * x : 1.055 * pow(x, 1 / 2.4) - 0.055
            return min(max(v, 0), 1)
        }
        return Color(
            .sRGB,
            red: gamma(4.0767416621 * l1 - 3.3077115913 * m1 + 0.2309699292 * s1),
            green: gamma(-1.2684380046 * l1 + 2.6097574011 * m1 - 0.3413193965 * s1),
            blue: gamma(-0.0041960863 * l1 - 0.7034186147 * m1 + 1.7076147010 * s1),
            opacity: alpha)
    }
}

// The chosen piece set's image for a piece key, falling back to the default set when the stored
// choice no longer exists.
enum PieceArt {
    static func name(set: String, piece: String) -> String {
        let id = PieceSets.all.contains { $0.id == set } ? set : GeneratedTheme.defaultPieces
        return PieceSets.imageName(set: id, piece: piece)
    }

    static func image(set: String, piece: String) -> some View {
        Image(name(set: set, piece: piece))
            .resizable()
            .interpolation(.high)
            .aspectRatio(contentMode: .fit)
            .accessibilityHidden(true)
    }
}
