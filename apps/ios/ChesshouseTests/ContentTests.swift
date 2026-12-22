// The bundled lessons (Resources/Generated/openings.json, from the content build) decode, and
// carry what the app relies on instead of chess rules: every learner step lists the legal moves
// from its position, including its own move.
import XCTest

@testable import ChesshouseCore

@MainActor
final class ContentTests: XCTestCase {
    private static let loaded = ContentStore(url: RepoFiles.openingsJSON)
    private var store: ContentStore { Self.loaded }

    // Decoding directly first, so a schema mismatch fails with the decoder's error message
    // (ContentStore falls back to no openings).
    func testOpeningsJSONDecodes() throws {
        let url = RepoFiles.openingsJSON
        XCTAssertTrue(
            FileManager.default.fileExists(atPath: url.path),
            "openings.json is missing: run pnpm --filter @chesshouse/ios generate")
        let list = try JSONDecoder().decode([Opening].self, from: Data(contentsOf: url))
        XCTAssertEqual(list.count, 40)
    }

    func testCounts() {
        let openings = store.openings
        XCTAssertEqual(openings.count, 40)
        XCTAssertEqual(openings.reduce(0) { $0 + $1.lines.count }, 156)
        XCTAssertEqual(Set(openings.map(\.slug)).count, openings.count, "duplicate slugs")
        XCTAssertEqual(openings.map(\.order), openings.map(\.order).sorted(), "not in order")
    }

    func testLearnerStepsCarryTheirLegalMoves() {
        var learnerSteps = 0
        for o in store.openings {
            for l in o.lines {
                XCTAssertFalse(l.steps.isEmpty, "\(o.slug)/\(l.id): no steps")
                for s in l.steps {
                    let at = "\(o.slug)/\(l.id) ply \(s.ply) \(s.san)"
                    if s.color == o.side {
                        learnerSteps += 1
                        let legal = s.legal ?? []
                        XCTAssertFalse(legal.isEmpty, "\(at): no legal moves")
                        XCTAssertTrue(legal.contains(s.uci), "\(at): \(s.uci) not in legal")
                    } else {
                        XCTAssertNil(s.legal, "\(at): an opponent step has legal moves")
                    }
                }
                // A line ends on the learner's move (CLAUDE.md, content rules).
                XCTAssertEqual(
                    l.steps.last?.color, o.side, "\(o.slug)/\(l.id): ends on the opponent")
            }
        }
        XCTAssertGreaterThan(learnerSteps, 0)
    }

    func testEveryLineKeyResolves() {
        for o in store.openings {
            XCTAssertEqual(store.opening(o.slug)?.slug, o.slug)
            for l in o.lines {
                let found = store.line(forKey: lineKey(o.slug, l.id))
                XCTAssertEqual(found?.0.slug, o.slug, lineKey(o.slug, l.id))
                XCTAssertEqual(found?.1.id, l.id, lineKey(o.slug, l.id))
            }
        }
        XCTAssertNil(store.line(forKey: "no-such-opening/main"))
        XCTAssertNil(store.line(forKey: "italian-game"))
    }
}
