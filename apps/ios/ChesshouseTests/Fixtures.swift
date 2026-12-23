// Small made-up openings and lines for the unit tests that don't need the real lessons. Moves are
// UCI only; nothing here is checked as chess.
@testable import ChesshouseCore

enum Fixtures {
    static func line(
        _ id: String, name: String? = nil, catalogName: String = "", kind: LineKind = .main,
        moves: [String] = ["e2e4"]
    ) -> Line {
        Line(
            id: id, name: name ?? id, intro: nil, plans: "", catalogName: catalogName,
            familyPly: 1, kind: kind, branchPly: 0,
            steps: moves.enumerated().map { i, uci in
                Step(
                    ply: i + 1, san: uci, uci: uci, color: i % 2 == 0 ? .white : .black,
                    fenBefore: "", fenAfter: "", comment: nil, arrows: [], highlights: [],
                    legal: nil)
            })
    }

    static func opening(
        _ slug: String, name: String? = nil, side: Side = .white, level: Level = .beginner,
        against: Against? = nil, order: Int = 0, lines: [Line] = []
    ) -> Opening {
        Opening(
            slug: slug, name: name ?? slug, side: side, level: level, summary: "", ideas: [],
            against: against, order: order, lines: lines)
    }
}
