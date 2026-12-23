// The three repertoire shelves (For White, against 1.e4, against 1.d4: the web's shelves()) and
// the first run's starter pick. Pure, so the unit tests run it on Linux (apps/ios/Package.swift).
import Foundation

enum ShelfID: String, CaseIterable, Sendable {
    case white, e4, d4

    func contains(_ o: Opening) -> Bool {
        switch self {
        case .white: return o.side == .white
        case .e4: return o.side == .black && o.against == .e4
        case .d4: return o.side == .black && o.against != .e4
        }
    }

    // The openings on this shelf, in catalog order.
    func items(_ openings: [Opening]) -> [Opening] {
        openings.filter(contains).sorted { $0.order < $1.order }
    }
}

// What the learner wants to build, from the first run's first question.
enum StarterPlan: String, CaseIterable, Sendable {
    case whole, white, black

    var shelves: [ShelfID] {
        switch self {
        case .whole: return [.white, .e4, .d4]
        case .white: return [.white]
        case .black: return [.e4, .d4]
        }
    }
}

enum StarterRepertoire {
    // One opening per shelf the plan needs: the first in catalog order at the learner's level,
    // or the first at any level when the shelf has none at it. Shelves with no openings are
    // skipped.
    static func pick(_ openings: [Opening], plan: StarterPlan, level: Level) -> [Opening] {
        plan.shelves.compactMap { shelf in
            let items = shelf.items(openings)
            return items.first { $0.level == level } ?? items.first
        }
    }
}
