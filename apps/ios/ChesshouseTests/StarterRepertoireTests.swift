// The three repertoire shelves and the first run's starter pick: one opening per shelf the plan
// needs, the first in catalog order at the learner's level, else the first at any level.
import XCTest

@testable import ChesshouseCore

final class StarterRepertoireTests: XCTestCase {
    private typealias F = Fixtures

    // Deliberately out of order, so the pick has to sort.
    private let openings: [Opening] = [
        F.opening("w-int", side: .white, level: .intermediate, order: 2),
        F.opening("w-beg", side: .white, level: .beginner, order: 4),
        F.opening("w-beg-late", side: .white, level: .beginner, order: 9),
        F.opening("w-int-first", side: .white, level: .intermediate, order: 1),
        F.opening("e4-beg", side: .black, level: .beginner, against: .e4, order: 6),
        F.opening("e4-int", side: .black, level: .intermediate, against: .e4, order: 5),
        F.opening("d4-int", side: .black, level: .intermediate, against: .d4, order: 3),
        F.opening("other-beg", side: .black, level: .beginner, against: .other, order: 8),
        F.opening("nil-int", side: .black, level: .intermediate, against: nil, order: 7),
    ]

    private func slugs(_ plan: StarterPlan, _ level: Level, _ list: [Opening]? = nil)
        -> [String]
    {
        StarterRepertoire.pick(list ?? openings, plan: plan, level: level).map(\.slug)
    }

    func testShelfMembership() {
        func shelves(_ slug: String) -> [ShelfID] {
            let o = openings.first { $0.slug == slug }!
            return ShelfID.allCases.filter { $0.contains(o) }
        }
        XCTAssertEqual(shelves("w-beg"), [.white])
        XCTAssertEqual(shelves("e4-int"), [.e4])
        XCTAssertEqual(shelves("d4-int"), [.d4])
        // Black openings not against 1.e4 (1.d4, other, or none given) sit on the d4 shelf.
        XCTAssertEqual(shelves("other-beg"), [.d4])
        XCTAssertEqual(shelves("nil-int"), [.d4])
        // A White opening's `against` doesn't matter.
        XCTAssertEqual(
            ShelfID.allCases.filter { $0.contains(F.opening("x", side: .white, against: .e4)) },
            [.white])
    }

    func testShelfItemsAreInCatalogOrder() {
        XCTAssertEqual(
            ShelfID.white.items(openings).map(\.slug),
            ["w-int-first", "w-int", "w-beg", "w-beg-late"])
        XCTAssertEqual(ShelfID.e4.items(openings).map(\.slug), ["e4-int", "e4-beg"])
        XCTAssertEqual(ShelfID.d4.items(openings).map(\.slug), ["d4-int", "nil-int", "other-beg"])
    }

    func testPlanShelves() {
        XCTAssertEqual(StarterPlan.whole.shelves, [.white, .e4, .d4])
        XCTAssertEqual(StarterPlan.white.shelves, [.white])
        XCTAssertEqual(StarterPlan.black.shelves, [.e4, .d4])
    }

    func testPickForEachPlanAndLevel() {
        XCTAssertEqual(slugs(.whole, .beginner), ["w-beg", "e4-beg", "other-beg"])
        XCTAssertEqual(slugs(.whole, .intermediate), ["w-int-first", "e4-int", "d4-int"])
        XCTAssertEqual(slugs(.white, .beginner), ["w-beg"])
        XCTAssertEqual(slugs(.white, .intermediate), ["w-int-first"])
        XCTAssertEqual(slugs(.black, .beginner), ["e4-beg", "other-beg"])
        XCTAssertEqual(slugs(.black, .intermediate), ["e4-int", "d4-int"])
    }

    // A shelf with nothing at the level falls back to its first opening at any level.
    func testFallsBackToAnyLevel() {
        let list = openings.filter { $0.slug != "e4-beg" && $0.slug != "other-beg" }
        XCTAssertEqual(slugs(.whole, .beginner, list), ["w-beg", "e4-int", "d4-int"])
        XCTAssertEqual(slugs(.black, .beginner, list), ["e4-int", "d4-int"])
    }

    func testEmptyShelvesAreSkipped() {
        let noBlack = openings.filter { $0.side == .white }
        XCTAssertEqual(slugs(.whole, .beginner, noBlack), ["w-beg"])
        XCTAssertEqual(slugs(.black, .intermediate, noBlack), [])
        let noD4 = openings.filter { ShelfID.d4.contains($0) == false }
        XCTAssertEqual(slugs(.black, .intermediate, noD4), ["e4-int"])
        XCTAssertEqual(slugs(.whole, .beginner, []), [])
    }

    // On the real lessons: every plan and level fills every shelf it needs, at the level asked.
    @MainActor
    func testRealLessons() {
        let real = ContentStore(url: RepoFiles.openingsJSON).openings
        XCTAssertFalse(real.isEmpty)
        for plan in StarterPlan.allCases {
            for level in Level.allCases {
                let picked = StarterRepertoire.pick(real, plan: plan, level: level)
                XCTAssertEqual(picked.count, plan.shelves.count, "\(plan) \(level)")
                for (o, shelf) in zip(picked, plan.shelves) {
                    XCTAssertTrue(shelf.contains(o), "\(plan) \(level): \(o.slug) not on \(shelf)")
                    XCTAssertEqual(o.level, level, "\(plan) \(level): \(o.slug)")
                    XCTAssertEqual(
                        o.slug, shelf.items(real).first { $0.level == level }?.slug,
                        "\(plan) \(level): not the first in order")
                }
            }
        }
    }
}
