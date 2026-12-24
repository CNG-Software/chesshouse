// The lessons, decoded from Resources/Generated/openings.json: the content build's app JSON
// (packages/openings/src/build.ts), the same shapes as packages/openings/src/types.ts plus
// `legal` on every learner step. The app never judges a move: every legal move the learner can
// try at a lesson position was computed by the build with chess.js (non-negotiable 6). Its one
// piece of chess-rule code, Games/GameReplay.swift, only replays games already played.
import Foundation

enum Side: String, Codable, Sendable { case white, black }
enum Level: String, Codable, Sendable, CaseIterable { case beginner, intermediate }
enum LineKind: String, Codable, Sendable { case main, sideline }
// PGN's [%cal]/[%csl] colour letters: Green (our idea), Red (danger), Yellow (hint), Blue.
enum ArrowColor: String, Codable, Sendable { case G, R, Y, B }

struct Arrow: Codable, Hashable, Sendable {
    let from: String; let to: String; let color: ArrowColor
}
struct Highlight: Codable, Hashable, Sendable { let square: String; let color: ArrowColor }

struct Step: Codable, Hashable, Sendable {
    let ply: Int  // 1-based: ply 1 is White's first move
    let san: String
    let uci: String
    let color: Side  // who made this move
    let fenBefore: String
    let fenAfter: String
    let comment: String?
    let arrows: [Arrow]
    let highlights: [Highlight]
    // Learner steps only: every legal move (UCI, promotions included) from fenBefore.
    let legal: [String]?
}

struct Line: Codable, Hashable, Sendable, Identifiable {
    let id: String
    let name: String
    let intro: String?
    let plans: String
    let catalogName: String
    let familyPly: Int
    let kind: LineKind
    let branchPly: Int
    let steps: [Step]
}

enum Against: String, Codable, Sendable { case e4, d4, other }

struct Opening: Codable, Hashable, Sendable, Identifiable {
    var id: String { slug }
    let slug: String
    let name: String
    let side: Side
    let level: Level
    let summary: String
    let ideas: [String]
    let against: Against?
    let order: Int
    let lines: [Line]
}

// The progress key for a line, the same as the web's lineKey (packages/openings/src/keys.ts).
func lineKey(_ slug: String, _ lineId: String) -> String { "\(slug)/\(lineId)" }

// All lessons, loaded once from the bundle.
@MainActor
final class ContentStore {
    static let shared = ContentStore()
    let openings: [Opening]
    private let bySlug: [String: Opening]

    convenience init(bundle: Bundle = .main) {
        self.init(url: bundle.url(forResource: "openings", withExtension: "json"))
    }

    // From a file path: the unit tests (apps/ios/Package.swift) read the generated JSON in place.
    init(url: URL?) {
        var list: [Opening] = []
        do {
            guard let url else { throw CocoaError(.fileNoSuchFile) }
            list = try JSONDecoder().decode([Opening].self, from: Data(contentsOf: url))
        } catch {
            // A stale or mismatched openings.json: run pnpm --filter @chesshouse/ios generate.
            // ContentTests fails on it too; release builds show an empty list rather than crash.
            assertionFailure("openings.json didn't load: \(error)")
        }
        openings = list.sorted { $0.order < $1.order }
        bySlug = Dictionary(uniqueKeysWithValues: openings.map { ($0.slug, $0) })
    }

    func opening(_ slug: String) -> Opening? { bySlug[slug] }

    func line(forKey key: String) -> (Opening, Line)? {
        let parts = key.split(separator: "/", maxSplits: 1).map(String.init)
        guard parts.count == 2, let o = bySlug[parts[0]],
            let l = o.lines.first(where: { $0.id == parts[1] })
        else { return nil }
        return (o, l)
    }
}
