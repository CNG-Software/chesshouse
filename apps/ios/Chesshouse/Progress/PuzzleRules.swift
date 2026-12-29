// The puzzle rules, a port of the puzzle section of apps/web/lib/progress.ts (the parity tests
// replay the "puzzle…" vectors against these). A missed puzzle comes back after a day, then once
// more three days later; two clean solves clear it. Change one side only with the other.
import Foundation

// A learner's record of one puzzle. solved: solved cleanly at least once; it never goes back.
// step: 0 nothing scheduled, 1 missed (returns a day later), 2 solved cleanly on that return
// (returns once more, three days later). `due` is set exactly when step isn't 0. `at` changes
// with every recorded try, and a merge keeps the later.
struct PuzzleMark: Codable, Equatable, Sendable {
    var slug: String
    var at: String
    var solved: Bool
    var step: Int
    var due: String?

    enum CodingKeys: String, CodingKey { case slug, at, solved, step, due }
}

extension PuzzleMark {
    // The web always writes `due`, null when nothing is scheduled.
    func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(slug, forKey: .slug)
        try c.encode(at, forKey: .at)
        try c.encode(solved, forKey: .solved)
        try c.encode(step, forKey: .step)
        try c.encode(due, forKey: .due)
    }
}

struct PuzzleRef: Codable, Equatable, Hashable, Sendable {
    let id: String
    let slug: String
}

// An opening's puzzle ids, easiest first.
struct PuzzleSet: Codable, Equatable, Sendable {
    let slug: String
    let ids: [String]
}

// How a set stands. solved: marks with `solved`. tried: any mark. waiting: scheduled, not due yet.
struct PuzzleCounts: Codable, Equatable, Sendable {
    var total = 0
    var solved = 0
    var tried = 0
    var due = 0
    var waiting = 0
}

// One database row per puzzle (public.puzzle_progress).
struct PuzzleRow: Codable, Equatable, Sendable {
    let puzzle_id: String
    let slug: String
    let solved: Bool
    let step: Int
    let due: String?
    let at: String

    enum CodingKeys: String, CodingKey { case puzzle_id, slug, solved, step, due, at }

    // Every column, null when empty: PostgREST bulk upserts need the same keys on every row.
    func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(puzzle_id, forKey: .puzzle_id)
        try c.encode(slug, forKey: .slug)
        try c.encode(solved, forKey: .solved)
        try c.encode(step, forKey: .step)
        try c.encode(due, forKey: .due)
        try c.encode(at, forKey: .at)
    }
}

extension ProgressRules {
    // Days until a puzzle at step 1 or 2 comes back, in 24-hour days from the try.
    static let puzzleDays = [1: 1, 2: 3]
    static let puzzleMix = 10

    // MARK: - Untrusted data

    // A full date-time with its offset, in the web's toISOString() form (milliseconds, "Z"), or
    // nil. Postgres prints "2026-12-26T10:00:00.12+00:00"; `at` is compared as text, so the same
    // moment must read the same everywhere. Digits past the milliseconds are cut, as in JS.
    static func isoOf(_ s: String?) -> String? {
        guard let s else { return nil }
        // Every date this app wrote: launch reads two for each puzzle on the main actor, and the
        // pattern and the formatters below are slow by comparison.
        if isCanonical(s) { return s }
        guard let m = s.wholeMatch(of: isoShape),
            let whole = ISODate.parse(String(m.1) + String(m.3))
        else { return nil }
        // Written from the digits, not through a Double, which could land a millisecond off.
        let ms = ((m.2.map(String.init) ?? "") + "000").prefix(3)
        return ISODate.string(whole).dropLast(4) + ms + "Z"
    }
    // Exactly "2026-12-26T10:00:00.000Z", with a real day and time.
    private static func isCanonical(_ s: String) -> Bool {
        let c = Array(s.utf8)
        guard c.count == 24 else { return false }
        for (i, ch) in zip(c, "0000-00-00T00:00:00.000Z".utf8) {
            if ch == 48 ? !(48...57).contains(i) : i != ch { return false }
        }
        func number(_ at: Int, _ length: Int = 2) -> Int {
            c[at..<(at + length)].reduce(0) { $0 * 10 + Int($1) - 48 }
        }
        let (year, month) = (number(0, 4), number(5))
        guard (1...12).contains(month), number(11) < 24, number(14) < 60, number(17) < 60 else {
            return false
        }
        let leap = year % 4 == 0 && (year % 100 != 0 || year % 400 == 0)
        let days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
        return (1...days[month - 1]).contains(number(8))
    }

    nonisolated(unsafe) private static let isoShape =
        #/([0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2})(?:\.([0-9]+))?(Z|[+-][0-9]{2}:[0-9]{2})/#

    // Dropped whole when anything is malformed, or when `due` is set without a step or missing
    // with one.
    static func cleanPuzzleMark(_ v: JSONValue?) -> PuzzleMark? {
        guard let m = v?.object, let slug = m["slug"]?.string, !slug.isEmpty,
            let solved = m["solved"]?.bool, let step = m["step"]?.integer, (0...2).contains(step),
            let at = isoOf(m["at"]?.string)
        else { return nil }
        if step == 0 {
            guard m["due"] == nil || m["due"] == .null else { return nil }
            return PuzzleMark(slug: slug, at: at, solved: solved, step: 0, due: nil)
        }
        guard let due = isoOf(m["due"]?.string) else { return nil }
        return PuzzleMark(slug: slug, at: at, solved: solved, step: step, due: due)
    }

    static func cleanPuzzles(_ v: JSONValue?) -> [String: PuzzleMark] {
        var out: [String: PuzzleMark] = [:]
        for (id, m) in v?.object ?? [:] where !id.isEmpty { out[id] = cleanPuzzleMark(m) }
        return out
    }

    // MARK: - Updates

    private static func isDue(_ m: PuzzleMark, _ now: Date) -> Bool {
        m.due.flatMap(ISODate.parse).map { $0 <= now } ?? false
    }

    // Records one finished try. clean: solved without a wrong move or a shown answer.
    // - Not clean: step 1, due in a day, whatever the step was; `solved` is kept.
    // - Clean with nothing scheduled: solved, and nothing is scheduled.
    // - Clean when due: solved; step 1 goes to step 2 (due in three days), step 2 to step 0.
    // - Clean but scheduled and not due yet (retried right away): returns `s` unchanged.
    static func withPuzzle(_ s: ProgressState, _ ref: PuzzleRef, clean: Bool, now: Date)
        -> ProgressState
    {
        let old = s.puzzles?[ref.id]
        if clean, let old, old.step != 0, !isDue(old, now) { return s }
        let step = !clean ? 1 : old?.step == 1 ? 2 : 0
        var next = s
        next.puzzles = s.puzzles ?? [:]
        next.puzzles?[ref.id] = PuzzleMark(
            slug: ref.slug, at: ISODate.string(now), solved: clean || old?.solved == true,
            step: step,
            due: puzzleDays[step].map {
                ISODate.string(now.addingTimeInterval(Double($0) * 86_400))
            })
        return next
    }

    // MARK: - Reads

    // Puzzles due now, most overdue first, then by id.
    static func duePuzzles(_ s: ProgressState, now: Date) -> [PuzzleRef] {
        (s.puzzles ?? [:])
            .filter { isDue($0.value, now) }
            .sorted {
                let (a, b) = ($0.value.due ?? "", $1.value.due ?? "")
                return a != b ? a < b : $0.key < $1.key
            }
            .map { PuzzleRef(id: $0.key, slug: $0.value.slug) }
    }

    static func puzzleCounts(_ s: ProgressState, _ ids: [String], now: Date) -> PuzzleCounts {
        var counts = PuzzleCounts(total: ids.count)
        for id in ids {
            guard let mark = s.puzzles?[id] else { continue }
            counts.tried += 1
            if mark.solved { counts.solved += 1 }
            if isDue(mark, now) {
                counts.due += 1
            } else if mark.step != 0 {
                counts.waiting += 1
            }
        }
        return counts
    }

    // What to play next from some sets, at most `size` (nil: all of it, the web's Infinity):
    // first their due puzzles (most overdue first, then by id), then the ones never tried, taking
    // one from each set in turn, easiest first. The turns start with the set that has the fewest
    // tried puzzles (ties in set order), so a mix over many starred openings reaches all of them.
    // A puzzle that is solved, or waiting for its date, isn't picked.
    static func pickPuzzles(_ s: ProgressState, _ sets: [PuzzleSet], now: Date, size: Int?)
        -> [PuzzleRef]
    {
        var slugOf: [String: String] = [:]
        for set in sets { for id in set.ids { slugOf[id] = set.slug } }
        var picked = duePuzzles(s, now: now).compactMap { ref in
            slugOf[ref.id].map { PuzzleRef(id: ref.id, slug: $0) }
        }
        struct Turn {
            let slug: String
            let untried: [String]
            let tried: Int
            let order: Int
        }
        var turns: [Turn] = []
        for (i, set) in sets.enumerated() {
            let untried = set.ids.filter { s.puzzles?[$0] == nil }
            turns.append(
                Turn(
                    slug: set.slug, untried: untried, tried: set.ids.count - untried.count,
                    order: i))
        }
        turns.sort { $0.tried != $1.tried ? $0.tried < $1.tried : $0.order < $1.order }
        let most = max(0, size ?? .max)
        for i in 0..<(turns.map(\.untried.count).max() ?? 0) {
            if picked.count >= most { break }
            for turn in turns where i < turn.untried.count {
                picked.append(PuzzleRef(id: turn.untried[i], slug: turn.slug))
            }
        }
        return Array(picked.prefix(most))
    }

    // MARK: - Account sync (pure; PuzzleSync does the I/O)

    static func toPuzzleRow(_ id: String, _ m: PuzzleMark) -> PuzzleRow {
        PuzzleRow(
            puzzle_id: id, slug: m.slug, solved: m.solved, step: m.step, due: m.due, at: m.at)
    }

    // Rows from the network are untrusted: malformed ones are dropped, and dates are normalised.
    static func fromPuzzleRows(_ rows: [JSONValue]) -> [String: PuzzleMark] {
        var out: [String: PuzzleMark] = [:]
        for row in rows {
            guard let id = row["puzzle_id"]?.string, !id.isEmpty, let mark = cleanPuzzleMark(row)
            else { continue }
            out[id] = mark
        }
        return out
    }

    // Per puzzle, the side with the later `at` wins (ties go local), but `solved` is true if
    // either side's is, since it never goes back.
    static func mergePuzzles(
        local: [String: PuzzleMark]?, remote: [String: PuzzleMark]?
    ) -> [String: PuzzleMark] {
        (remote ?? [:]).merging(local ?? [:]) { theirs, mine in
            var won = mine.at >= theirs.at ? mine : theirs
            won.solved = mine.solved || theirs.solved
            return won
        }
    }

    // Ids whose mark changed between two states (for pushing only what changed).
    static func changedPuzzles(_ prev: ProgressState, _ next: ProgressState) -> [String] {
        (next.puzzles ?? [:]).filter { $0.value != prev.puzzles?[$0.key] }.keys.sorted()
    }
}
