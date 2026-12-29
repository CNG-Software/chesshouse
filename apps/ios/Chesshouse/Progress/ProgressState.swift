// Learner progress, the SAME JSON as the web's ProgressState v1 (apps/web/lib/progress.ts), so
// a state saved here round-trips through Supabase to the website and back unchanged. Dates stay
// ISO-8601 strings exactly as the web writes them (with milliseconds, "Z"); parse them with
// `ISODate.parse` when you need a Date. Only ProgressStore writes these (non-negotiable 5).
import Foundation

struct ProgressState: Codable, Equatable, Sendable {
    var version: Int = 1
    var lines: [String: LineProgress] = [:]
    var lastOpened: LastOpened?
    var repertoire: [String: RepertoireMark]?
    // The linked Chess.com account ("Your games"). A merge keeps the later `at`; an unlink is
    // `username: nil` (a tombstone). `through`: the newest game whose holes were already added
    // (a merge keeps the later). `last`: the most recently linked username, kept through an
    // unlink, so relinking it keeps `through` (no double count).
    var chesscom: ChessComLink?
    // Opening puzzles the learner has tried, by puzzle id (PuzzleRules.swift).
    var puzzles: [String: PuzzleMark]?

    static let empty = ProgressState()
}

struct LastOpened: Codable, Equatable, Sendable {
    var slug: String
    var at: String
}

struct RepertoireMark: Codable, Equatable, Sendable {
    var on: Bool
    var at: String
}

// The web's ChessComLink: all four keys always written, null when empty.
struct ChessComLink: Codable, Equatable, Sendable {
    var username: String?
    var at: String
    var through: String?
    var last: String?

    init(username: String?, at: String, through: String?, last: String?) {
        self.username = username
        self.at = at
        self.through = through
        self.last = last
    }
    enum CodingKeys: String, CodingKey { case username, at, through, last }
    func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(username, forKey: .username)
        try c.encode(at, forKey: .at)
        try c.encode(through, forKey: .through)
        try c.encode(last, forKey: .last)
    }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        username = try c.decodeIfPresent(String.self, forKey: .username)
        at = try c.decode(String.self, forKey: .at)
        through = try c.decodeIfPresent(String.self, forKey: .through)
        last = try c.decodeIfPresent(String.self, forKey: .last)
    }
}

// A learner move a Chess.com game left our line at, to add as one trouble-spot miss (the web's
// HoleSpot in lib/game-insights.ts): the line, the ply, and the line's own move there.
struct HoleSpot: Codable, Equatable, Hashable, Sendable {
    var key: String
    var ply: Int
    var uci: String
    var san: String
}

struct LineProgress: Codable, Equatable, Sendable {
    var learnedAt: String?
    var card: StoredCard?
    var lastDrill: LastDrill?
    var trouble: Trouble?

    // The web always writes these three keys, as null when empty; keep that on encode.
    enum CodingKeys: String, CodingKey { case learnedAt, card, lastDrill, trouble }
    func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(learnedAt, forKey: .learnedAt)
        try c.encode(card, forKey: .card)
        try c.encode(lastDrill, forKey: .lastDrill)
        try c.encodeIfPresent(trouble, forKey: .trouble)
    }
    init(
        learnedAt: String? = nil, card: StoredCard? = nil, lastDrill: LastDrill? = nil,
        trouble: Trouble? = nil
    ) {
        self.learnedAt = learnedAt
        self.card = card
        self.lastDrill = lastDrill
        self.trouble = trouble
    }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        learnedAt = try c.decodeIfPresent(String.self, forKey: .learnedAt)
        card = try c.decodeIfPresent(StoredCard.self, forKey: .card)
        lastDrill = try c.decodeIfPresent(LastDrill.self, forKey: .lastDrill)
        trouble = try c.decodeIfPresent(Trouble.self, forKey: .trouble)
    }
}

// ts-fsrs 6's Card as the web stores it (dates as strings). Field names match its JSON.
struct StoredCard: Codable, Equatable, Sendable {
    var due: String
    var stability: Double
    var difficulty: Double
    var elapsed_days: Int?  // older ts-fsrs wrote it; kept if present
    var scheduled_days: Int
    var reps: Int
    var lapses: Int
    var learning_steps: Int
    var state: Int  // 0 New, 1 Learning, 2 Review, 3 Relearning
    var last_review: String?

    // Cards written before ts-fsrs 5 have no learning_steps; missing counters default to 0 so
    // an old card from the account still loads (ProgressRules treats them the same way).
    init(
        due: String, stability: Double, difficulty: Double, elapsed_days: Int? = nil,
        scheduled_days: Int, reps: Int, lapses: Int, learning_steps: Int, state: Int,
        last_review: String?
    ) {
        self.due = due
        self.stability = stability
        self.difficulty = difficulty
        self.elapsed_days = elapsed_days
        self.scheduled_days = scheduled_days
        self.reps = reps
        self.lapses = lapses
        self.learning_steps = learning_steps
        self.state = state
        self.last_review = last_review
    }
    enum CodingKeys: String, CodingKey {
        case due, stability, difficulty, elapsed_days, scheduled_days, reps, lapses
        case learning_steps, state, last_review
    }
    // Like ts-fsrs: last_review is written as null when absent; elapsed_days only when an old
    // card carried it.
    func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(due, forKey: .due)
        try c.encode(stability, forKey: .stability)
        try c.encode(difficulty, forKey: .difficulty)
        try c.encodeIfPresent(elapsed_days, forKey: .elapsed_days)
        try c.encode(scheduled_days, forKey: .scheduled_days)
        try c.encode(reps, forKey: .reps)
        try c.encode(lapses, forKey: .lapses)
        try c.encode(learning_steps, forKey: .learning_steps)
        try c.encode(state, forKey: .state)
        try c.encode(last_review, forKey: .last_review)
    }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        due = try c.decode(String.self, forKey: .due)
        stability = try c.decode(Double.self, forKey: .stability)
        difficulty = try c.decode(Double.self, forKey: .difficulty)
        elapsed_days = try c.decodeIfPresent(Int.self, forKey: .elapsed_days)
        scheduled_days = try c.decodeIfPresent(Int.self, forKey: .scheduled_days) ?? 0
        reps = try c.decodeIfPresent(Int.self, forKey: .reps) ?? 0
        lapses = try c.decodeIfPresent(Int.self, forKey: .lapses) ?? 0
        learning_steps = try c.decodeIfPresent(Int.self, forKey: .learning_steps) ?? 0
        state = try c.decode(Int.self, forKey: .state)
        last_review = try c.decodeIfPresent(String.self, forKey: .last_review)
    }
}

struct LastDrill: Codable, Equatable, Sendable {
    var at: String
    var mistakes: Int
    var revealed: Int
}

// Trouble spots, keyed by ply (String(index into line.steps)). An empty `spots` is a tombstone.
struct Trouble: Codable, Equatable, Sendable {
    var at: String
    var spots: [String: TroubleMark]
}

struct TroubleMark: Codable, Equatable, Sendable {
    var uci: String
    var san: String
    var misses: Int
    var clean: Int
    var at: String
}

// A learner move in a line: its index into line.steps, and the move itself.
struct MoveRef: Codable, Equatable, Hashable, Sendable {
    var ply: Int
    var uci: String
    var san: String
}

struct DrillResult: Equatable, Sendable {
    var mistakes: Int
    var revealed: Int
    var missed: [MoveRef] = []
    var played: [MoveRef] = []
}

struct PracticeResult: Equatable, Sendable {
    var missed: [MoveRef]
    var played: [MoveRef]
}

struct TroubleSpot: Equatable, Sendable {
    var key: String
    var ply: Int
    var mark: TroubleMark
}

enum LineStatus: Equatable, Sendable {
    case new  // never drilled
    case due(since: Date)
    case scheduled(due: Date, state: ScheduledState)
    enum ScheduledState: Equatable, Sendable { case learning, review }
}

// The web's ISO strings: `new Date().toISOString()` → "2026-01-01T09:10:00.000Z".
enum ISODate {
    nonisolated(unsafe) private static let withMs: ISO8601DateFormatter = {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return f
    }()
    nonisolated(unsafe) private static let plain = ISO8601DateFormatter()
    static func string(_ d: Date) -> String { withMs.string(from: d) }
    static func parse(_ s: String) -> Date? { withMs.date(from: s) ?? plain.date(from: s) }
}
