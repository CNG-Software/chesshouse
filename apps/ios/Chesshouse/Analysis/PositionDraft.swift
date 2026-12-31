// A position being checked or set up: what stands on the 64 squares, whose move it is, the
// castling rights and which squares the reader wasn't sure of. Plain values; the rules about
// which positions can be played from are PositionSetup's.
import Foundation

struct PositionDraft: Equatable {
    // Piece keys ("wN") in a FEN's order: a8, b8 ... h1.
    private(set) var cells: [String?]
    private(set) var unsure: Set<Int>
    private(set) var orientation: Side
    var turn: Side
    // Rights the pieces allow but the user switched off: every possible one is on by default.
    private var refused: Set<Character> = []

    // A diagram as it was read, seen the way it was printed.
    init(read: BoardRead) {
        cells = Self.cells(read.placement)
        unsure = Set(read.sure.indices.filter { read.sure[$0] < BoardReader.sure })
        orientation = read.fromBlack ? .black : .white
        // White to move, unless Black is in check in the diagram: then it can only be Black's.
        let white = PositionSetup.fen(placement: read.placement, turn: .white, castling: "")
        turn = PositionSetup.problem(white) == .blackInCheck ? .black : .white
    }

    // The position on the analysis board, as it stands.
    init(fen: String, orientation: Side) {
        let fields = fen.split(separator: " ").map(String.init)
        cells = Self.cells(fields.first ?? "")
        unsure = []
        self.orientation = orientation
        turn = fields.count > 1 && fields[1] == "b" ? .black : .white
        let rights = fields.count > 2 ? fields[2] : ""
        refused = Set(PositionSetup.possibleCastling(placement).filter { !rights.contains($0) })
    }

    static func empty(orientation: Side) -> PositionDraft {
        PositionDraft(fen: "8/8/8/8/8/8/8/8 w - - 0 1", orientation: orientation)
    }

    var placement: String {
        (0..<8).map { row in
            var text = ""
            var gap = 0
            for cell in cells[(row * 8)..<(row * 8 + 8)] {
                guard let cell else {
                    gap += 1
                    continue
                }
                if gap > 0 { text += String(gap) }
                gap = 0
                let letter = String(cell.suffix(1))
                text += cell.hasPrefix("w") ? letter : letter.lowercased()
            }
            return text + (gap > 0 ? String(gap) : "")
        }.joined(separator: "/")
    }

    // "KQkq", those the pieces allow; and of them the ones switched on.
    var possibleRights: String { PositionSetup.possibleCastling(placement) }
    func allows(_ right: Character) -> Bool { !refused.contains(right) }

    var fen: String {
        PositionSetup.fen(
            placement: placement, turn: turn,
            castling: possibleRights.filter { !refused.contains($0) })
    }
    var problem: PositionProblem? { PositionSetup.problem(fen) }

    // MARK: - Changes

    mutating func put(_ piece: String?, at i: Int) {
        guard cells.indices.contains(i) else { return }
        cells[i] = piece
        unsure.remove(i)
    }

    mutating func checked(_ i: Int) { unsure.remove(i) }

    mutating func allow(_ right: Character, _ on: Bool) {
        if on { refused.remove(right) } else { refused.insert(right) }
    }

    // "Black at the bottom": what's on the screen stays where it is and the squares get their
    // other names, so the placement turns half round with the board.
    mutating func turnAround() {
        cells.reverse()
        unsure = Set(unsure.map { 63 - $0 })
        orientation = orientation == .white ? .black : .white
    }

    // Without a picture to keep to, the board is simply seen from the other side.
    mutating func flip() { orientation = orientation == .white ? .black : .white }

    // Both keep the side that is at the bottom.
    mutating func clear() { self = .empty(orientation: orientation) }
    mutating func setUpStart() {
        self = PositionDraft(fen: GameReplay.startFen, orientation: orientation)
    }

    // MARK: - Squares

    static func square(_ i: Int) -> String { Squares.name(file: i % 8, rank: 8 - i / 8) }

    static func index(_ square: String) -> Int? {
        Squares.parse(square).map { (8 - $0.rank) * 8 + $0.file }
    }

    private static func cells(_ fen: String) -> [String?] {
        let placed = Placement.parse(fen)
        return (0..<64).map { placed[square($0)] }
    }
}
