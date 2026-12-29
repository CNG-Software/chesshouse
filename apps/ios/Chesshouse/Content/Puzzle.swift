// Opening puzzles, decoded from Resources/Generated: the same shapes as `Puzzle` in
// packages/openings/src/types.ts, with `legal` on the learner's steps, so the app never judges a
// move (non-negotiable 6). Two files, both written by scripts/export-ios.ts:
//   - puzzle-ids.json, {slug: [id]}, easiest first: small, read on first use. Counts, the Review
//     badge and picking what's next need nothing else.
//   - puzzles.json, every puzzle: large, so it's read only when a puzzle is opened, off the main
//     actor.
// Pure Foundation, Linux-safe: the tests load the files by path.
import Foundation

enum PuzzleLevel: String, Codable, Sendable { case easy, medium, hard }

struct PuzzleStep: Codable, Hashable, Sendable {
    let san: String
    let uci: String
    let color: Side  // who makes this move
    let fenBefore: String
    let fenAfter: String
    // The last step only, when it's checkmate: every move that mates here (its own included).
    let mates: [String]?
    // The learner's steps only: every legal move (UCI, promotions included) from fenBefore.
    let legal: [String]?
    // Beside `mates` when it lists more than this step's own move: the other mates, by UCI.
    var otherMates: [String: OtherMate]? = nil
}

// Another checkmate: how it's written and the position after it. The app plays no move itself.
struct OtherMate: Codable, Hashable, Sendable {
    let san: String
    let fenAfter: String
}

struct Puzzle: Codable, Hashable, Sendable, Identifiable {
    let id: String  // the Lichess puzzle id, unique across the app
    let slug: String
    let level: PuzzleLevel
    let rating: Int
    let idea: String  // our own sentence about the tactic; shown only once it's solved
    let gameUrl: String
    // Step 0 is the opponent's move that sets the puzzle up; then the learner and the opponent
    // alternate, and the last step is the learner's.
    let steps: [PuzzleStep]
}

// Every opening's puzzle ids, easiest first.
struct PuzzleIndex: Sendable {
    let ids: [String: [String]]  // slug -> ids
    private let slugOf: [String: String]  // id -> slug

    init(ids: [String: [String]]) {
        self.ids = ids
        slugOf = Dictionary(
            ids.flatMap { slug, list in list.map { ($0, slug) } }, uniquingKeysWith: { a, _ in a })
    }

    init(url: URL?) {
        guard let url, let data = try? Data(contentsOf: url),
            let ids = try? JSONDecoder().decode([String: [String]].self, from: data)
        else {
            // Run pnpm --filter @chesshouse/ios generate. Without it the app has no puzzles.
            assertionFailure("puzzle-ids.json didn't load")
            self.init(ids: [:])
            return
        }
        self.init(ids: ids)
    }

    static let shared = PuzzleIndex(
        url: Bundle.main.url(forResource: "puzzle-ids", withExtension: "json"))

    func set(_ slug: String) -> PuzzleSet { PuzzleSet(slug: slug, ids: ids[slug] ?? []) }

    // The ones that still exist, under the opening they're in now: a puzzle a refresh dropped
    // can't be played, so it isn't counted either.
    func existing(_ refs: [PuzzleRef]) -> [PuzzleRef] {
        refs.compactMap { ref in slugOf[ref.id].map { PuzzleRef(id: ref.id, slug: $0) } }
    }
}

// The puzzles themselves. An actor, so decoding never runs on the main one; read once.
actor PuzzleLibrary {
    static let shared = PuzzleLibrary(
        url: Bundle.main.url(forResource: "puzzles", withExtension: "json"))

    private let url: URL?
    private var byId: [String: Puzzle]?

    init(url: URL?) { self.url = url }

    static func decode(_ url: URL) throws -> [String: [Puzzle]] {
        try JSONDecoder().decode([String: [Puzzle]].self, from: Data(contentsOf: url))
    }

    // The puzzles for some refs, in their order; ones that no longer exist are left out.
    func puzzles(_ refs: [PuzzleRef]) -> [Puzzle] {
        if byId == nil, let url, let all = try? Self.decode(url) {
            byId = Dictionary(
                all.values.joined().map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
        }
        return refs.compactMap { byId?[$0.id] }
    }
}
