// "Your games": what a learner's own Chess.com games say about the openings Chesshouse teaches.
// The Swift twin of apps/web/lib/game-insights.ts, which is the REFERENCE; GameInsightsVectorTests
// replays its parity vectors (fixtures/progress-vectors.json). Pure Foundation, Linux-safe.
//
// No chess rules (non-negotiable 6): a game is compared with our lines as SAN TEXT. Plies are
// 0-based indexes into a line's steps, like trouble-spot keys, so a ply's move number is
// ply / 2 + 1.
import Foundation

enum GameResult: String, Codable, Sendable { case win, loss, draw }
enum LeftBy: String, Codable, Sendable { case you, opponent }

// One line of ours, as the analysis needs it (the web's static /data/book route).
struct BookLine: Codable, Equatable, Sendable {
    let key: String  // "slug/lineId"
    let slug: String
    let opening: String  // the opening's name
    let side: Side  // the learner's side in this opening
    let kind: LineKind
    let familyPly: Int  // 1-based (Line.familyPly): plies from the start that reach the opening
    let sans: [String]  // the line's moves, SAN with + and # stripped
    let ucis: [String]  // the same moves as UCI (for trouble marks)
    var name: String? = nil  // the line's name, for display only (left out of the JSON when nil)
}

// One finished game, from the learner's side.
struct GameInput: Codable, Equatable, Sendable {
    let id: String  // the game's URL
    let endTime: String  // ISO-8601, as ISODate writes it
    let color: Side  // the learner's colour in it
    let result: GameResult
    let sans: [String]  // movetext(pgn)
}

struct GameVerdict: Codable, Equatable, Sendable {
    let id: String
    let endTime: String
    let color: Side
    let result: GameResult
    // nil when the game never reached one of our openings for the learner's colour.
    var slug: String? = nil
    var lineKey: String? = nil  // the line it followed longest (first in content order on a tie)
    // Where it left that line (0-based ply), who left it, with what, and what the line plays.
    // nil when the game followed the line to its end (or ended inside it).
    var leftPly: Int? = nil
    var leftBy: LeftBy? = nil
    var played: String? = nil
    var expected: String? = nil
}

// A move of ours the learner keeps leaving.
struct Hole: Codable, Equatable, Sendable {
    let lineKey: String
    let ply: Int
    let expectedSan: String
    let playedSan: String  // the learner's most common replacement
    let count: Int  // games that left the line here on the learner's move
    let losses: Int  // of those, games lost
}

// Where opponents leave our line (not a learner mistake).
struct OpponentExit: Codable, Equatable, Sendable {
    let lineKey: String
    let ply: Int
    let playedSan: String
    let count: Int
}

struct RecentGames: Codable, Equatable, Sendable {
    let games: Int
    let losses: Int
}

struct OpeningInsight: Codable, Equatable, Sendable {
    let slug: String
    let opening: String
    let games: Int
    let wins: Int
    let losses: Int
    let draws: Int
    let recent: RecentGames  // the last RECENT games in this opening
    let holes: [Hole]  // most games first
    let opponentExits: [OpponentExit]  // most games first
}

struct GameSummary: Codable, Equatable, Sendable {
    let openings: [OpeningInsight]  // most losses first, then most games
    let outside: Int  // games in openings we don't teach (or as the other colour)
    let total: Int
}

// Wins, draws and losses over some games.
struct Tally: Codable, Equatable, Sendable {
    var games = 0
    var wins = 0
    var draws = 0
    var losses = 0

    mutating func add(_ r: GameResult) {
        games += 1
        switch r {
        case .win: wins += 1
        case .draw: draws += 1
        case .loss: losses += 1
        }
    }
}

// The learner's results in one Lichess opening family, with one colour.
struct OpeningRecord: Codable, Equatable, Sendable {
    let games: Int
    let wins: Int
    let draws: Int
    let losses: Int
    let family: String
    let color: Side

    init(family: String, color: Side, _ t: Tally) {
        games = t.games
        wins = t.wins
        draws = t.draws
        losses = t.losses
        self.family = family
        self.color = color
    }
}

struct GamesRecord: Codable, Equatable, Sendable {
    var all = Tally()
    var white = Tally()  // the learner played White
    var black = Tally()
    var best: OpeningRecord? = nil  // the highest score, nil unless there's a real best and worst
    var worst: OpeningRecord? = nil
}

// A game as the record counts it.
struct RecordGame: Codable, Equatable, Sendable {
    let color: Side
    let result: GameResult
    let family: String?  // its Lichess family, nil when it has no name
}

enum GameInsights {
    // An opening counts for best and worst from this many games on.
    static let recordMinGames = 5

    static let recent = 10
    // A hole becomes a trouble spot only once it shows up in this many analysed games, so a
    // one-off slip doesn't fill Review.
    static let holeMinGames = 2

    // MARK: - Movetext

    // The SAN moves of a PGN's movetext, with + # ! ? stripped: headers, {comments},
    // (variations), $NAGs, move numbers ("1." and "1...") and the result token are dropped.
    //
    // In the TS order: tag pairs `[Name "value"]` (the value may hold escaped quotes), `{...}`
    // comments, `;` comments to the end of the line, `%` escape lines, parenthesised variations
    // (innermost first, until none is left) and `$n` NAGs are cut. What is left is split on
    // whitespace; a result token is skipped, a leading move number (digits then dots) is cut,
    // then + # ! ? are dropped, and an empty token is skipped. The patterns spell out JS's `\s`,
    // `\d` and `.`, which ICU (NSRegularExpression) reads more widely.
    static func movetext(_ pgn: String) -> [String] {
        var text = pgn
        text = replace(tagPair, in: text)
        text = replace(braceComment, in: text)
        text = replace(lineComment, in: text)
        text = replace(escapeLine, in: text)
        var prev = ""
        while prev != text {
            prev = text
            text = replace(variation, in: text)
        }
        text = replace(nag, in: text)
        var out: [String] = []
        for token in text.components(separatedBy: jsSpaces) {
            if results.contains(token) { continue }
            let san = bare(dropMoveNumber(token))
            if !san.isEmpty { out.append(san) }
        }
        return out
    }

    // JS's \s, character for character.
    private static let jsSpaceClass =
        "\\t\\n\\u000B\\f\\r \\u00A0\\u1680\\u2000-\\u200A\\u2028\\u2029\\u202F\\u205F\\u3000\\uFEFF"
    private static let jsSpaces = CharacterSet(
        charactersIn:
            "\t\n\u{0B}\u{0C}\r \u{A0}\u{1680}\u{2028}\u{2029}\u{202F}\u{205F}\u{3000}\u{FEFF}"
    ).union(CharacterSet(charactersIn: "\u{2000}"..."\u{200A}"))

    private static func regex(_ pattern: String, lines: Bool = false) -> NSRegularExpression {
        // The patterns are constants; a typo fails every test at once.
        try! NSRegularExpression(pattern: pattern, options: lines ? [.anchorsMatchLines] : [])
    }
    private static let tagPair = regex(
        "\\[[^\\]\"]*\"(?:[^\"\\\\]|\\\\[^\\n\\r\\u2028\\u2029])*\"[\(jsSpaceClass)]*\\]")
    private static let braceComment = regex("\\{[^}]*\\}")
    private static let lineComment = regex(";[^\\n]*")
    private static let escapeLine = regex("^%[^\\n]*", lines: true)
    private static let variation = regex("\\([^()]*\\)")
    private static let nag = regex("\\$[0-9]+")

    private static func replace(_ re: NSRegularExpression, in text: String) -> String {
        re.stringByReplacingMatches(
            in: text, range: NSRange(text.startIndex..., in: text), withTemplate: " ")
    }

    // "12." "12..." or a bare "..." cut from the front; digits without a dot stay.
    private static func dropMoveNumber(_ token: String) -> String {
        let digits = token.prefix { ("0"..."9").contains($0) }
        let rest = token.dropFirst(digits.count)
        let dots = rest.prefix { $0 == "." }
        return dots.isEmpty ? token : String(rest.dropFirst(dots.count))
    }

    private static let results: Set<String> = ["1-0", "0-1", "1/2-1/2", "*"]
    private static let draws: Set<String> = [
        "agreed", "repetition", "stalemate", "insufficient", "50move", "timevsinsufficient",
    ]

    // A Chess.com player `result` code as the learner's result: "win", the draw codes, anything
    // else a loss.
    static func resultOf(_ code: String) -> GameResult {
        if code == "win" { return .win }
        return draws.contains(code) ? .draw : .loss
    }

    // A SAN as compared: check, mate and annotation marks dropped.
    static func bare(_ san: String) -> String {
        san.filter { $0 != "+" && $0 != "#" && $0 != "!" && $0 != "?" }
    }

    // JS's string order (UTF-16 code units), so sorts and ties agree with the reference.
    static func less(_ a: String, _ b: String) -> Bool {
        a.utf16.lexicographicallyPrecedes(b.utf16)
    }

    // MARK: - Verdict

    // How one game went against our lines for the learner's colour; the TS doc comment says
    // precisely how. Lines of the learner's side only; a line's match is the plies from the start
    // where game and line play the same (bare) move; an opening is reached when one of its lines
    // matched at least max(1, familyPly) plies; the verdict's line is the longest match among
    // reached openings' lines, the first in book order on a tie.
    static func verdict(_ game: GameInput, _ book: [BookLine]) -> GameVerdict {
        var out = GameVerdict(
            id: game.id, endTime: game.endTime, color: game.color, result: game.result)
        let sans = game.sans.map(bare)
        let lines = book.filter { $0.side == game.color }
        let matched = lines.map { l in
            var n = 0
            while n < l.sans.count && n < sans.count && bare(l.sans[n]) == sans[n] { n += 1 }
            return n
        }
        var reached = Set<String>()
        for (i, l) in lines.enumerated() where matched[i] >= max(1, l.familyPly) {
            reached.insert(l.slug)
        }
        var best = -1
        for (i, l) in lines.enumerated()
        where reached.contains(l.slug) && (best < 0 || matched[i] > matched[best]) {
            best = i
        }
        guard best >= 0 else { return out }
        let line = lines[best]
        out.slug = line.slug
        out.lineKey = line.key
        let ply = matched[best]
        if ply >= line.sans.count || ply >= sans.count { return out }
        let yours = (ply % 2 == 0) == (game.color == .white)
        out.leftPly = ply
        out.leftBy = yours ? .you : .opponent
        out.played = sans[ply]
        out.expected = bare(line.sans[ply])
        return out
    }

    // MARK: - Summary

    // Newest first by endTime (as strings), then id ascending; and oldest first.
    private static func newestFirst(_ a: GameVerdict, _ b: GameVerdict) -> Bool {
        a.endTime != b.endTime ? less(b.endTime, a.endTime) : less(a.id, b.id)
    }
    private static func oldestFirst(_ a: GameVerdict, _ b: GameVerdict) -> Bool {
        a.endTime != b.endTime ? less(a.endTime, b.endTime) : less(a.id, b.id)
    }

    // Each game once: a repeated id keeps its first verdict.
    private static func unique(_ verdicts: [GameVerdict]) -> [GameVerdict] {
        var seen = Set<String>()
        return verdicts.filter { seen.insert($0.id).inserted }
    }

    private struct HoleKey: Hashable {
        let lineKey: String
        let ply: Int
    }

    // A learner's own exit from a line.
    private static func holeKey(_ v: GameVerdict) -> HoleKey? {
        guard v.leftBy == .you, let k = v.lineKey, let p = v.leftPly else { return nil }
        return HoleKey(lineKey: k, ply: p)
    }

    // The verdicts per opening; the TS doc comment says precisely how (dedupe by id, newest
    // first, holes and opponent exits grouped and sorted, openings by losses, games, book order).
    static func summarise(_ verdicts: [GameVerdict], _ book: [BookLine]) -> GameSummary {
        var order: [String: (index: Int, opening: String)] = [:]
        for (index, l) in book.enumerated() where order[l.slug] == nil {
            order[l.slug] = (index, l.opening)
        }
        let games = unique(verdicts).sorted(by: newestFirst)
        var bySlug: [String: [GameVerdict]] = [:]
        var outside = 0
        for v in games {
            if let slug = v.slug, order[slug] != nil {
                bySlug[slug, default: []].append(v)
            } else {
                outside += 1
            }
        }
        let lost = { (vs: ArraySlice<GameVerdict>) in vs.filter { $0.result == .loss }.count }

        var openings: [OpeningInsight] = bySlug.map { slug, vs in
            var holes:
                [HoleKey: (expected: String, count: Int, losses: Int, played: [String: Int])] =
                    [:]
            struct ExitKey: Hashable {
                let lineKey: String
                let ply: Int
                let played: String
            }
            var exits: [ExitKey: Int] = [:]
            for v in vs {
                if let key = holeKey(v) {
                    var h = holes[key] ?? (v.expected ?? "", 0, 0, [:])
                    h.count += 1
                    if v.result == .loss { h.losses += 1 }
                    h.played[v.played ?? "", default: 0] += 1
                    holes[key] = h
                } else if v.leftBy == .opponent, let k = v.lineKey, let p = v.leftPly {
                    exits[ExitKey(lineKey: k, ply: p, played: v.played ?? ""), default: 0] += 1
                }
            }
            let holeList = holes.map { key, h in
                var playedSan = ""
                var most = 0
                for (san, n) in h.played where n > most || (n == most && less(san, playedSan)) {
                    playedSan = san
                    most = n
                }
                return Hole(
                    lineKey: key.lineKey, ply: key.ply, expectedSan: h.expected,
                    playedSan: playedSan, count: h.count, losses: h.losses)
            }
            .sorted { a, b in
                if a.count != b.count { return a.count > b.count }
                if a.losses != b.losses { return a.losses > b.losses }
                if a.ply != b.ply { return a.ply < b.ply }
                return less(a.lineKey, b.lineKey)
            }
            let exitList = exits.map { k, n in
                OpponentExit(lineKey: k.lineKey, ply: k.ply, playedSan: k.played, count: n)
            }
            .sorted { a, b in
                if a.count != b.count { return a.count > b.count }
                if a.ply != b.ply { return a.ply < b.ply }
                if a.lineKey != b.lineKey { return less(a.lineKey, b.lineKey) }
                return less(a.playedSan, b.playedSan)
            }
            let all = vs[...]
            return OpeningInsight(
                slug: slug, opening: order[slug]!.opening, games: vs.count,
                wins: vs.filter { $0.result == .win }.count, losses: lost(all),
                draws: vs.filter { $0.result == .draw }.count,
                recent: RecentGames(games: min(recent, vs.count), losses: lost(all.prefix(recent))),
                holes: holeList, opponentExits: exitList)
        }
        openings.sort { a, b in
            if a.losses != b.losses { return a.losses > b.losses }
            if a.games != b.games { return a.games > b.games }
            return order[a.slug]!.index < order[b.slug]!.index
        }
        return GameSummary(openings: openings, outside: outside, total: games.count)
    }

    // MARK: - Record

    // The learner's record: totals, by colour, and their best and worst openings; the TS doc
    // comment says precisely how. An opening is a family with one colour, scored (wins + draws /
    // 2) / games, compared in whole numbers so no rounding can differ from the reference; ties go
    // to more games, then the name, then White. No best or worst unless two openings have at
    // least recordMinGames games and their scores differ.
    static func record(_ games: [RecordGame]) -> GamesRecord {
        struct Key: Hashable {
            let family: String
            let color: Side
        }
        var out = GamesRecord()
        var groups: [Key: Tally] = [:]
        for g in games {
            out.all.add(g.result)
            if g.color == .white { out.white.add(g.result) } else { out.black.add(g.result) }
            if let family = g.family {
                groups[Key(family: family, color: g.color), default: Tally()].add(g.result)
            }
        }
        let openings =
            groups.filter { $0.value.games >= recordMinGames }
            .map { OpeningRecord(family: $0.key.family, color: $0.key.color, $0.value) }
        // Above 0 when a scores higher than b.
        let score = { (a: OpeningRecord, b: OpeningRecord) in
            (2 * a.wins + a.draws) * b.games - (2 * b.wins + b.draws) * a.games
        }
        let tie = { (a: OpeningRecord, b: OpeningRecord) -> Bool in
            if a.games != b.games { return a.games > b.games }
            if a.family != b.family { return less(a.family, b.family) }
            return a.color == .white && b.color == .black
        }
        // `min(by:)` with "comes first" as the order.
        let best = openings.min { a, b in
            let s = score(a, b)
            return s != 0 ? s > 0 : tie(a, b)
        }
        let worst = openings.min { a, b in
            let s = score(a, b)
            return s != 0 ? s < 0 : tie(a, b)
        }
        if let best, let worst, score(best, worst) > 0 {
            out.best = best
            out.worst = worst
        }
        return out
    }

    // MARK: - Trouble spots

    // The trouble spots to add: one per game newer than `since` (endTime > since as strings; all
    // when nil) that left a line on the learner's move at a (lineKey, ply) seen in at least
    // holeMinGames of all the verdicts. Oldest game first; the mark is our move at that ply.
    // Verdicts are deduplicated by id; a game whose line or ply the book doesn't have is skipped.
    static func newHoleSpots(_ verdicts: [GameVerdict], _ book: [BookLine], since: String?)
        -> [HoleSpot]
    {
        let games = unique(verdicts)
        var seen: [HoleKey: Int] = [:]
        for v in games { if let k = holeKey(v) { seen[k, default: 0] += 1 } }
        var lines: [String: BookLine] = [:]
        for l in book where lines[l.key] == nil { lines[l.key] = l }
        var out: [HoleSpot] = []
        for v in games.sorted(by: oldestFirst) {
            guard let k = holeKey(v) else { continue }
            if let since, !less(since, v.endTime) { continue }
            if seen[k, default: 0] < holeMinGames { continue }
            guard let line = lines[k.lineKey], k.ply >= 0,
                k.ply < line.ucis.count, k.ply < line.sans.count
            else { continue }
            let uci = line.ucis[k.ply]
            let san = line.sans[k.ply]
            if !uci.isEmpty && !san.isEmpty {
                out.append(HoleSpot(key: k.lineKey, ply: k.ply, uci: uci, san: san))
            }
        }
        return out
    }

    // The book from the lessons, as the web's app/data/book/route.ts builds it: every line of
    // every opening in content order (ties break by it), check signs stripped from the SAN.
    static func book(_ openings: [Opening]) -> [BookLine] {
        openings.flatMap { o in
            o.lines.map { l in
                BookLine(
                    key: lineKey(o.slug, l.id), slug: o.slug, opening: o.name, side: o.side,
                    kind: l.kind, familyPly: l.familyPly,
                    sans: l.steps.map { bareChecks($0.san) }, ucis: l.steps.map(\.uci),
                    name: l.name)
            }
        }
    }

    // The web route strips only check signs here (the analysis strips the rest itself).
    private static func bareChecks(_ san: String) -> String {
        san.filter { $0 != "+" && $0 != "#" }
    }
}
