// Square maths and FEN piece placement, for the board and the position editor. No chess rules
// (CONTRACT.md "Ground rules"). Pure Foundation, Linux-safe: the unit tests compile it.
import Foundation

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
