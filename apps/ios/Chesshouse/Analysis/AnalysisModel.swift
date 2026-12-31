// The Analysis tab's state: the line on the board, whose side is at the bottom, and what the
// openings catalog and our lessons know about the position (the site's components/analysis/
// analysis-view.tsx and analysis-text.tsx). The line's rules are AnalysisLine's.
//
// One shared model, so the position stays while the app is open, through every tab switch. In
// memory only: nothing here is saved, synced or part of the learner's progress.
import Foundation
import Observation

// What covers the board: the camera and its check screen, or a position set up by hand.
enum AnalysisSetup: String, Identifiable {
    case scan, byHand
    var id: String { rawValue }
}

@MainActor @Observable final class AnalysisModel {
    static let shared = AnalysisModel()

    private(set) var line = AnalysisLine()
    private(set) var legal: [String] = []  // the moves of the side to move, for the board
    private(set) var end: PositionEnd?
    private(set) var facts: AnalysisFacts?  // nil until the first position has been looked up
    var orientation: Side = .white
    var setup: AnalysisSetup?

    @ObservationIgnored private var lookup: Task<Void, Never>?

    init() { positionChanged() }

    var fen: String { line.fen }
    var usualStart: Bool { line.start == GameReplay.startFen }
    var fresh: Bool { usualStart && line.moves.isEmpty }
    // A diagram with Black to move starts its numbering at "1...".
    var blackFirst: Bool { line.start.split(separator: " ").dropFirst().first == "b" }

    // Returns whether the move was legal, which the board has checked already.
    @discardableResult func play(_ uci: String) -> Bool {
        guard let next = line.played(uci: uci) else { return false }
        show(next)
        return true
    }

    func step(to ply: Int) { show(line.stepped(to: ply)) }

    // A diagram or a position set up by hand, seen from the side it was checked from.
    func start(from fen: String, orientation: Side) {
        self.orientation = orientation
        show(AnalysisLine(start: fen))
    }

    // The board stays the way round it was, as on the web.
    func startOver() { show(AnalysisLine()) }

    // The spoken and shown number of the move at `index` in the line: "1..." or "12.".
    func number(_ index: Int) -> String { Figurine.number(index: index + (blackFirst ? 1 : 0)) }

    private func show(_ next: AnalysisLine) {
        guard next != line else { return }
        line = next
        positionChanged()
    }

    private func positionChanged() {
        let position = BoardPosition(fen: line.fen)
        legal = position?.legalUcis() ?? []
        end = position?.end
        // The names need every reply played, and the first time the catalog read and the lessons
        // indexed, so they come a moment later. The last answer stays up meanwhile (AnalysisFacts
        // says which position it's about), so stepping doesn't blink.
        lookup?.cancel()
        let line = line
        let openings = ContentStore.shared.openings
        lookup = Task {
            let facts = await Task.detached(priority: .userInitiated) {
                AnalysisFacts(line, openings: openings)
            }.value
            if !Task.isCancelled { self.facts = facts }
        }
    }
}

// What the catalog and our lessons say about a position.
struct AnalysisFacts: Sendable {
    struct NamedMove: Identifiable, Sendable {
        let uci: String
        let san: String
        let name: String
        var id: String { uci }
    }
    struct LessonHit: Identifiable, Sendable {
        let key: String  // the line's progress key
        let label: String
        var id: String { key }
    }

    let fen: String  // the position they're about
    // The deepest named position up to the one on the board, and how many moves in it is.
    let opening: (name: String, at: Int)?
    let moves: [NamedMove]
    let lessons: [LessonHit]

    static let mostMoves = 12
    static let mostLessons = 4

    init(_ line: AnalysisLine, openings: [Opening]) {
        fen = line.fen
        let names = OpeningNames.shared
        opening =
            (0...line.at).reversed().lazy
            .compactMap { at in
                names?.name(Self.epd(at > 0 ? line.moves[at - 1].fen : line.start)).map { ($0, at) }
            }.first
        // Every legal move that reaches a named position, the most written-about openings first.
        moves = Array(
            (BoardPosition(fen: line.fen)?.replies() ?? [])
                .compactMap { reply in
                    names?.name(reply.epd).map {
                        NamedMove(uci: reply.uci, san: reply.san, name: $0)
                    }
                }
                .sorted {
                    let (a, b) = (Self.weight($0.name), Self.weight($1.name))
                    return a == b ? Self.before(($0.name, $0.san), ($1.name, $1.san)) : a > b
                }
                .prefix(Self.mostMoves))
        lessons = Array(Lessons.at(Self.epd(line.fen), in: openings).prefix(Self.mostLessons))
    }

    private static func epd(_ fen: String) -> String {
        fen.split(separator: " ").prefix(4).joined(separator: " ")
    }

    // By name, then by move, compared as the website's `<` does (UTF-16, not the phone's language).
    private static func before(_ a: (String, String), _ b: (String, String)) -> Bool {
        let (x, y) = a.0 == b.0 ? (a.1, b.1) : (a.0, b.0)
        return x.utf16.lexicographicallyPrecedes(y.utf16)
    }

    // How many of the catalog's names share this one's family ("Sicilian Defense: ...").
    private static func weight(_ name: String) -> Int {
        families[OpeningNames.family(of: name)] ?? 0
    }
    private static let families: [String: Int] = Dictionary(
        (OpeningNames.shared?.names.values.map { (OpeningNames.family(of: $0), 1) } ?? []),
        uniquingKeysWith: +)

    // The lines that pass through each position, indexed once: the lessons are part of the app
    // and never change while it runs.
    private enum Lessons {
        private static let lock = NSLock()
        nonisolated(unsafe) private static var index: [String: [LessonHit]]?

        static func at(_ epd: String, in openings: [Opening]) -> [LessonHit] {
            lock.withLock {
                let known = index ?? build(openings)
                index = known
                return known[epd] ?? []
            }
        }

        private static func build(_ openings: [Opening]) -> [String: [LessonHit]] {
            var out: [String: [LessonHit]] = [:]
            for o in openings {
                for l in o.lines {
                    let hit = LessonHit(key: lineKey(o.slug, l.id), label: "\(o.name): \(l.name)")
                    for position in Set(l.steps.map { epd($0.fenAfter) }) {
                        out[position, default: []].append(hit)
                    }
                }
            }
            return out
        }
    }
}
