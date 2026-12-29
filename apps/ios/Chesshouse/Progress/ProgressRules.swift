// The pure progress rules, a line-for-line port of apps/web/lib/progress.ts so the app and the
// site grade, schedule, clean and merge progress identically (the parity tests replay vectors
// generated from progress.ts against these). Change one side only together with the other.
//
// Each line is one FSRS card. A drill grades the card: no mistakes = Good, one = Hard, two or
// more (or the answer was revealed) = Again.
import FSRS
import Foundation

// One database row per line (supabase/migrations: public.line_progress).
struct LineRow: Codable, Equatable, Sendable {
    let line_key: String
    let learned_at: String?
    let card: StoredCard?
    let last_drill: LastDrill?
    let trouble: Trouble?

    init(
        line_key: String, learned_at: String?, card: StoredCard?, last_drill: LastDrill?,
        trouble: Trouble?
    ) {
        self.line_key = line_key
        self.learned_at = learned_at
        self.card = card
        self.last_drill = last_drill
        self.trouble = trouble
    }

    // Rows come from the network: a malformed field decodes as missing (fromRows then drops
    // what it can't use) instead of failing the whole batch.
    init(from decoder: Decoder) throws {
        self.init(json: try JSONValue(from: decoder))
    }

    init(json v: JSONValue) {
        line_key = v["line_key"]?.string ?? ""
        learned_at = v["learned_at"]?.string
        card = v["card"].flatMap(ProgressRules.lenientCard)
        last_drill = v["last_drill"].flatMap(ProgressRules.lenientDrill)
        trouble = v["trouble"].flatMap(ProgressRules.cleanTrouble)
    }

    // Always writes all five keys, null when empty, like the web's row objects.
    func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(line_key, forKey: .line_key)
        try c.encode(learned_at, forKey: .learned_at)
        try c.encode(card, forKey: .card)
        try c.encode(last_drill, forKey: .last_drill)
        try c.encode(trouble, forKey: .trouble)
    }
    enum CodingKeys: String, CodingKey { case line_key, learned_at, card, last_drill, trouble }
}

enum ProgressRules {
    // Right-first-time passes in a row that resolve a trouble spot.
    static let resolveAfter = 2

    // ts-fsrs 6 as the web uses it: `fsrs({ enable_fuzz: false })`, i.e. all its defaults.
    static let scheduler = FSRS(
        parameters: FSRSParameters(
            requestRetention: 0.9,
            maximumInterval: 36500,
            w: FSRSDefaults.defaultWv6,
            enableFuzz: false,
            enableShortTerm: true,
            learningSteps: ["1m", "10m"],
            relearningSteps: ["10m"]
        ))

    // MARK: - Untrusted data

    // Builds a state, leaving out empty optional parts so stored JSON stays minimal.
    private static func stateOf(
        _ lines: [String: LineProgress], _ lastOpened: LastOpened?,
        _ repertoire: [String: RepertoireMark]?, _ chesscom: ChessComLink?,
        _ puzzles: [String: PuzzleMark]? = nil
    ) -> ProgressState {
        ProgressState(
            version: 1, lines: lines, lastOpened: lastOpened,
            repertoire: (repertoire?.isEmpty ?? true) ? nil : repertoire, chesscom: chesscom,
            puzzles: (puzzles?.isEmpty ?? true) ? nil : puzzles)
    }

    static func cleanLastOpened(_ v: JSONValue?) -> LastOpened? {
        guard let slug = v?["slug"]?.string, let at = v?["at"]?.string else { return nil }
        return LastOpened(slug: slug, at: at)
    }

    // Keep only well-formed marks.
    static func cleanRepertoire(_ v: JSONValue?) -> [String: RepertoireMark] {
        var out: [String: RepertoireMark] = [:]
        guard let o = v?.object else { return out }
        for (slug, m) in o {
            if !slug.isEmpty, let on = m["on"]?.bool, let at = m["at"]?.string {
                out[slug] = RepertoireMark(on: on, at: at)
            }
        }
        return out
    }

    // Dropped whole unless `at` is a date, the username a string or null (present), `through` a
    // date, null or absent, and `last` a string, null or absent. A username is trimmed (as JS
    // trims), and an empty one reads as nil (unlinked). A linked link's `last` is its username;
    // an unlinked one keeps its trimmed `last`.
    static func cleanChessCom(_ v: JSONValue?) -> ChessComLink? {
        guard let c = v?.object, let at = c["at"]?.string, isIso(at) else { return nil }
        let username: String?
        switch c["username"] {
        case .null: username = nil
        case .string(let s): username = s
        default: return nil
        }
        let through: String?
        switch c["through"] {
        case nil, .null: through = nil
        case .string(let s) where isIso(s): through = s
        default: return nil
        }
        let last: String?
        switch c["last"] {
        case nil, .null: last = nil
        case .string(let s): last = s
        default: return nil
        }
        let name = jsTrimmedName(username)
        return ChessComLink(
            username: name, at: at, through: through, last: name ?? jsTrimmedName(last))
    }

    // The same checks on an already-typed link (vectors and decoded rows).
    static func cleanChessCom(_ c: ChessComLink) -> ChessComLink? {
        guard isIso(c.at), c.through == nil || isIso(c.through) else { return nil }
        let name = jsTrimmedName(c.username)
        return ChessComLink(
            username: name, at: c.at, through: c.through, last: name ?? jsTrimmedName(c.last))
    }

    // JS `name?.trim() || null`: String.prototype.trim's whitespace and line terminators.
    private static let jsWhitespace = CharacterSet(
        charactersIn:
            "\t\n\u{0B}\u{0C}\r \u{A0}\u{1680}\u{2000}\u{2001}\u{2002}\u{2003}\u{2004}"
            + "\u{2005}\u{2006}\u{2007}\u{2008}\u{2009}\u{200A}\u{2028}\u{2029}\u{202F}"
            + "\u{205F}\u{3000}\u{FEFF}")
    static func jsTrimmedName(_ s: String?) -> String? {
        guard let s else { return nil }
        let t = s.trimmingCharacters(in: jsWhitespace)
        return t.isEmpty ? nil : t
    }

    // JS `!Number.isNaN(Date.parse(v))`: the ISO forms JS writes and reads (date-only, with or
    // without seconds and milliseconds). Exotic formats JS also accepts are treated as invalid.
    static func isIso(_ s: String?) -> Bool {
        guard let s else { return false }
        if ISODate.parse(s) != nil { return true }
        return isoFallback.contains { $0.date(from: s) != nil }
    }

    nonisolated(unsafe) private static let isoFallback: [DateFormatter] = [
        "yyyy-MM-dd", "yyyy-MM", "yyyy", "yyyy-MM-dd'T'HH:mm", "yyyy-MM-dd'T'HH:mm:ss",
        "yyyy-MM-dd'T'HH:mm:ss.SSS", "yyyy-MM-dd'T'HH:mmXXXXX",
    ].map { format in
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.timeZone = TimeZone(secondsFromGMT: 0)
        f.dateFormat = format
        return f
    }

    private static func isCount(_ v: JSONValue?, _ min: Int) -> Int? {
        guard let n = v?.integer, n >= min else { return nil }
        return n
    }

    // A malformed object is dropped whole, a malformed spot alone. An empty `spots` is kept: it
    // is a tombstone (see nextTrouble).
    static func cleanTrouble(_ v: JSONValue) -> Trouble? {
        guard let t = v.object, let at = t["at"]?.string, isIso(at), let spots = t["spots"]?.object
        else { return nil }
        var out: [String: TroubleMark] = [:]
        for (ply, m) in spots {
            guard !ply.isEmpty, ply.allSatisfy({ $0.isASCII && $0.isNumber }),
                let uci = m["uci"]?.string, !uci.isEmpty,
                let san = m["san"]?.string, !san.isEmpty,
                let misses = isCount(m["misses"], 1),
                let clean = isCount(m["clean"], 0), clean < resolveAfter,
                let markAt = m["at"]?.string, isIso(markAt)
            else { continue }
            out[ply] = TroubleMark(uci: uci, san: san, misses: misses, clean: clean, at: markAt)
        }
        return Trouble(at: at, spots: out)
    }

    // The same checks on already-typed trouble (rows decoded elsewhere).
    static func cleanTrouble(_ t: Trouble) -> Trouble? {
        guard isIso(t.at) else { return nil }
        return Trouble(
            at: t.at,
            spots: t.spots.filter { ply, m in
                !ply.isEmpty && ply.allSatisfy({ $0.isASCII && $0.isNumber }) && !m.uci.isEmpty
                    && !m.san.isEmpty && m.misses >= 1 && m.clean >= 0 && m.clean < resolveAfter
                    && isIso(m.at)
            })
    }

    // A stored card. The web keeps whatever object it finds; Swift needs the fields, so a card
    // missing its date or memory state is dropped. Counters older ts-fsrs didn't write default to 0.
    static func lenientCard(_ v: JSONValue) -> StoredCard? {
        guard let o = v.object, let due = o["due"]?.string,
            let stability = o["stability"]?.number, let difficulty = o["difficulty"]?.number,
            let state = o["state"]?.integer
        else { return nil }
        return StoredCard(
            due: due,
            stability: stability,
            difficulty: difficulty,
            elapsed_days: o["elapsed_days"]?.integer,
            scheduled_days: o["scheduled_days"]?.integer ?? 0,
            reps: o["reps"]?.integer ?? 0,
            lapses: o["lapses"]?.integer ?? 0,
            learning_steps: o["learning_steps"]?.integer ?? 0,
            state: state,
            last_review: o["last_review"]?.string)
    }

    static func lenientDrill(_ v: JSONValue) -> LastDrill? {
        guard let o = v.object, let at = o["at"]?.string else { return nil }
        return LastDrill(
            at: at, mistakes: o["mistakes"]?.integer ?? 0, revealed: o["revealed"]?.integer ?? 0)
    }

    // A stored line: kept as it is (as far as Swift's types allow), with its trouble cleaned.
    private static func cleanLine(_ o: [String: JSONValue]) -> LineProgress {
        var line = LineProgress(
            learnedAt: o["learnedAt"]?.string,
            card: o["card"].flatMap(lenientCard),
            lastDrill: o["lastDrill"].flatMap(lenientDrill))
        if let t = o["trouble"] { line.trouble = cleanTrouble(t) }
        return line
    }

    static func parse(_ raw: String?) -> ProgressState {
        // Unreadable progress starts fresh rather than crashing the app.
        guard let raw, !raw.isEmpty, let data = JSONValue.parse(raw), data["version"]?.number == 1
        else { return .empty }
        var entries: [(String, JSONValue)] = []
        switch data["lines"] {
        case .object(let o): entries = Array(o)
        case .array(let a): entries = a.enumerated().map { (String($0.offset), $0.element) }
        default: return .empty
        }
        var lines: [String: LineProgress] = [:]
        for (k, p) in entries { if let o = p.object { lines[k] = cleanLine(o) } }
        return stateOf(
            lines, cleanLastOpened(data["lastOpened"]), cleanRepertoire(data["repertoire"]),
            cleanChessCom(data["chesscom"]), cleanPuzzles(data["puzzles"]))
    }

    // MARK: - Grading and status

    static func gradeFor(mistakes: Int, revealed: Int) -> Int {
        if revealed > 0 || mistakes >= 2 { return 1 }  // Again
        if mistakes == 1 { return 2 }  // Hard
        return 3  // Good
    }

    static func statusOf(_ p: LineProgress?, now: Date) -> LineStatus {
        guard let card = p?.card, let due = ISODate.parse(card.due) else { return .new }
        if due <= now { return .due(since: due) }
        let learning = card.state == 1 || card.state == 3
        return .scheduled(due: due, state: learning ? .learning : .review)
    }

    // MARK: - Updates

    static func withLearned(_ s: ProgressState, _ key: String, now: Date) -> ProgressState {
        var next = s
        var line = s.lines[key] ?? LineProgress()
        line.learnedAt = ISODate.string(now)
        next.lines[key] = line
        return next
    }

    static func withOpened(_ s: ProgressState, _ slug: String, now: Date) -> ProgressState {
        var next = s
        next.lastOpened = LastOpened(slug: slug, at: ISODate.string(now))
        return next
    }

    static func withRepertoire(_ s: ProgressState, _ slug: String, on: Bool, now: Date)
        -> ProgressState
    {
        var next = s
        var rep = s.repertoire ?? [:]
        rep[slug] = RepertoireMark(on: on, at: ISODate.string(now))
        next.repertoire = rep
        return next
    }

    static func inRepertoire(_ s: ProgressState, _ slug: String) -> Bool {
        s.repertoire?[slug]?.on == true
    }

    static func repertoireSlugs(_ s: ProgressState) -> [String] {
        (s.repertoire ?? [:]).filter { $0.value.on }.map(\.key).sorted()
    }

    static func withDrill(_ s: ProgressState, _ key: String, _ r: DrillResult, now: Date)
        -> ProgressState
    {
        let prev = s.lines[key] ?? LineProgress()
        let card = prev.card.map(toCard) ?? FSRSDefaults().createEmptyCard(now: now)
        let grade = Rating(rawValue: gradeFor(mistakes: r.mistakes, revealed: r.revealed))!
        // ts-fsrs throws on a corrupt memory state or a clock set before the last review, and the
        // web then saves nothing; do the same (the drill isn't recorded) instead of crashing.
        guard var next = try? scheduler.next(card: card, now: now, grade: grade).card else {
            return s
        }
        next = withTsFsrsHardStep(next, from: card, grade: grade, now: now)
        let stamp = ISODate.string(now)
        var line = LineProgress(
            learnedAt: prev.learnedAt ?? stamp,
            card: fromCard(next, elapsedDays: prev.card?.elapsed_days),
            lastDrill: LastDrill(at: stamp, mistakes: r.mistakes, revealed: r.revealed))
        if let t = nextTrouble(prev.trouble, missed: r.missed, played: r.played, now: now).trouble {
            line.trouble = t
        }
        var out = s
        out.lines[key] = line
        return out
    }

    // swift-fsrs 6.0.0 rounds the Hard learning step to whole minutes, but ts-fsrs 6 keeps it
    // exact (rounded to the second): with steps 1m/10m, Hard in learning is due after
    // (1 + 10) / 2 = 5.5 minutes on the web and 6 here. Only the due date differs (the memory
    // state and step index don't depend on it), so re-derive it the ts-fsrs way
    // (calculateLearningSteps in ts-fsrs's learning-steps middleware).
    private static func withTsFsrsHardStep(_ next: Card, from card: Card, grade: Rating, now: Date)
        -> Card
    {
        guard grade == .hard, card.state != .review,
            next.state == .learning || next.state == .relearning
        else { return next }
        let p = scheduler.parameters
        let steps = card.state == .relearning ? p.relearningSteps : p.learningSteps
        guard card.learningSteps < steps.count,
            let first = steps.first.flatMap({ try? convertStepUnitToMinutes($0) })
        else { return next }
        let hard: Double
        if steps.count > 1, let second = try? convertStepUnitToMinutes(steps[1]) {
            hard = Double(first + second) / 2
        } else {
            hard = Double(first) * 1.5
        }
        guard hard > 0, hard < 1440 else { return next }
        var out = next
        out.due = now.addingTimeInterval((hard * 60).rounded(.toNearestOrAwayFromZero))
        return out
    }

    // MARK: - Trouble spots (docs/decisions/learning.md)

    private static func validRef(_ r: MoveRef) -> Bool { r.ply >= 0 && !r.uci.isEmpty }

    // A line's trouble after one run. Each missed move becomes a spot or counts one more miss,
    // and its clean streak restarts. Each move played right where a spot exists adds one to its
    // streak, and `resolveAfter` in a row resolve it. A spot whose uci no longer matches the move
    // at its ply (the lesson was edited) starts over on a miss and is dropped on a clean pass.
    //
    // `changed` is false (and `trouble` is `prev`) when nothing changed. When the last spot goes,
    // `{ at, spots: {} }` is kept as a TOMBSTONE: merge keeps the side with the later
    // `trouble.at`, whole, so the resolving side must still carry its `at`, or an older device's
    // copy of the spot would win the merge and bring it back.
    private static func nextTrouble(
        _ prev: Trouble?, missed: [MoveRef], played: [MoveRef], now: Date
    ) -> (trouble: Trouble?, changed: Bool) {
        let at = ISODate.string(now)
        var spots = prev?.spots ?? [:]
        var changed = false
        var missedPlies = Set<Int>()
        for m in missed {
            if !validRef(m) || missedPlies.contains(m.ply) { continue }
            missedPlies.insert(m.ply)
            let old = spots[String(m.ply)]
            let misses = (old?.uci == m.uci ? old!.misses : 0) + 1
            spots[String(m.ply)] = TroubleMark(
                uci: m.uci, san: m.san, misses: misses, clean: 0, at: at)
            changed = true
        }
        var playedPlies = Set<Int>()  // a ply counts once per run, however often it's passed
        for p in played {
            guard validRef(p), !missedPlies.contains(p.ply), !playedPlies.contains(p.ply),
                var old = spots[String(p.ply)]
            else { continue }
            playedPlies.insert(p.ply)
            old.clean += 1
            if old.uci != p.uci || old.clean >= resolveAfter {
                spots[String(p.ply)] = nil
            } else {
                spots[String(p.ply)] = old
            }
            changed = true
        }
        return changed ? (Trouble(at: at, spots: spots), true) : (prev, false)
    }

    // A short practice drill around a trouble spot: updates the line's trouble spots only. The
    // FSRS card, lastDrill and learnedAt stay as they were, since a partial run shouldn't
    // reschedule the line. Returns `s` unchanged when nothing changed.
    static func withPractice(_ s: ProgressState, _ key: String, _ r: PracticeResult, now: Date)
        -> ProgressState
    {
        let prev = s.lines[key]
        let next = nextTrouble(prev?.trouble, missed: r.missed, played: r.played, now: now)
        guard next.changed, let trouble = next.trouble else { return s }
        var line = prev ?? LineProgress()
        line.trouble = trouble
        var out = s
        out.lines[key] = line
        return out
    }

    // Drops one spot (its move no longer matches the lesson, e.g. the line was edited). The last
    // spot leaves a tombstone, as in nextTrouble. Returns `s` unchanged when there is no such spot.
    static func withoutTrouble(_ s: ProgressState, _ key: String, ply: Int, now: Date)
        -> ProgressState
    {
        guard var line = s.lines[key], var trouble = line.trouble,
            trouble.spots[String(ply)] != nil
        else { return s }
        trouble.spots[String(ply)] = nil
        trouble.at = ISODate.string(now)
        line.trouble = trouble
        var out = s
        out.lines[key] = line
        return out
    }

    // Every trouble spot across lines: most missed first, then most recently missed.
    static func troubleSpots(_ s: ProgressState) -> [TroubleSpot] {
        var out: [TroubleSpot] = []
        for (key, p) in s.lines {
            for (ply, mark) in p.trouble?.spots ?? [:] {
                out.append(TroubleSpot(key: key, ply: Int(ply) ?? 0, mark: mark))
            }
        }
        return out.sorted { a, b in
            if a.mark.misses != b.mark.misses { return a.mark.misses > b.mark.misses }
            if a.mark.at != b.mark.at { return a.mark.at > b.mark.at }
            if a.key != b.key { return a.key < b.key }
            return a.ply < b.ply
        }
    }

    // MARK: - Your games (Games/GameInsights.swift; docs/decisions/learning.md)

    // Links a Chess.com username (trimmed; empty or nil unlinks). `through` survives an unlink,
    // and a relink of the `last` name (ignoring case); another name's games are all read afresh.
    // `last` remembers the most recent name through an unlink.
    static func withChessCom(_ s: ProgressState, _ username: String?, now: Date) -> ProgressState {
        let name = jsTrimmedName(username)
        let old = s.chesscom
        let keep = name == nil || old?.last?.lowercased() == name!.lowercased()
        var next = s
        next.chesscom = ChessComLink(
            username: name, at: ISODate.string(now), through: keep ? old?.through : nil,
            last: name ?? old?.last)
        return next
    }

    // Adds the holes from the learner's games as trouble spots, on lines they study only: each
    // spot is one miss of our move at that ply, through the same rules as a drill (nextTrouble; a
    // repeated spot counts again), and `through` moves on to the later of the old one and
    // `through` (`at` is kept: it dates the username). Returns `s` unchanged when nothing is
    // linked or nothing changed.
    static func withGameHoles(
        _ s: ProgressState, _ spots: [HoleSpot], through: String, now: Date
    ) -> ProgressState {
        guard var link = s.chesscom else { return s }
        // Only lines the learner studies: learned or drilled, or in a starred opening (the slug
        // is the key up to the first "/").
        func studied(_ key: String) -> Bool {
            let line = s.lines[key]
            let slug = String(key.prefix { $0 != "/" })
            return !(line?.learnedAt ?? "").isEmpty || line?.card != nil
                || inRepertoire(s, slug)
        }
        var lines = s.lines
        var linesChanged = false
        for spot in spots {
            if !studied(spot.key) { continue }
            let prev = lines[spot.key]
            let missed = [MoveRef(ply: spot.ply, uci: spot.uci, san: spot.san)]
            let next = nextTrouble(prev?.trouble, missed: missed, played: [], now: now)
            guard next.changed, let trouble = next.trouble else { continue }
            var line = prev ?? LineProgress()
            line.trouble = trouble
            lines[spot.key] = line
            linesChanged = true
        }
        let newest = later(link.through, through)
        if !linesChanged && newest == link.through { return s }
        link.through = newest
        var out = s
        out.lines = lines
        out.chesscom = link
        return out
    }

    // Lines due now, most overdue first. Equal due dates keep key order (the web keeps object
    // insertion order, which a Swift dictionary doesn't have).
    static func dueKeys(_ s: ProgressState, now: Date) -> [String] {
        s.lines
            .compactMap { key, p -> (String, String)? in
                guard case .due = statusOf(p, now: now), let due = p.card?.due else { return nil }
                return (key, due)
            }
            .sorted { $0.1 != $1.1 ? $0.1 < $1.1 : $0.0 < $1.0 }
            .map(\.0)
    }

    // Future due dates (after `now`) of drilled lines, soonest first: for reminders and widgets.
    static func upcomingDue(_ s: ProgressState, now: Date, limit: Int) -> [Date] {
        Array(
            s.lines.values
                .compactMap { $0.card.flatMap { ISODate.parse($0.due) } }
                .filter { $0 > now }
                .sorted()
                .prefix(max(0, limit)))
    }

    // MARK: - Account sync (pure; ProgressSync does the I/O)

    // Rows from the network are untrusted: anything malformed is dropped, not crashed on.
    static func fromRows(
        _ rows: [LineRow], lastOpened: LastOpened?, repertoire: [String: RepertoireMark]?,
        chesscom: ChessComLink? = nil
    ) -> ProgressState {
        var lines: [String: LineProgress] = [:]
        for row in rows {
            if row.line_key.isEmpty { continue }
            let card = row.card.flatMap { isIso($0.due) ? $0 : nil }
            let drill = row.last_drill.flatMap { isIso($0.at) ? $0 : nil }
            var line = LineProgress(
                learnedAt: isIso(row.learned_at) ? row.learned_at : nil,
                card: card != nil && drill != nil ? card : nil,
                lastDrill: card != nil && drill != nil ? drill : nil)
            if let t = row.trouble.flatMap(cleanTrouble) { line.trouble = t }
            lines[row.line_key] = line
        }
        let last = lastOpened.flatMap { isIso($0.at) ? $0 : nil }
        return stateOf(
            lines, last, (repertoire ?? [:]).filter { !$0.key.isEmpty },
            chesscom.flatMap(cleanChessCom))
    }

    // The same from the learner row's raw JSON (`last_opened`, `repertoire`, `chesscom`), checked
    // as the web checks its `unknown` inputs.
    static func fromRows(
        _ rows: [LineRow], rawLastOpened lastOpened: JSONValue?,
        rawRepertoire repertoire: JSONValue?, rawChessCom chesscom: JSONValue? = nil
    ) -> ProgressState {
        fromRows(
            rows, lastOpened: cleanLastOpened(lastOpened), repertoire: cleanRepertoire(repertoire),
            chesscom: cleanChessCom(chesscom))
    }

    static func toRow(_ key: String, _ p: LineProgress) -> LineRow {
        LineRow(
            line_key: key, learned_at: p.learnedAt, card: p.card, last_drill: p.lastDrill,
            trouble: p.trouble)
    }

    // The web's `later`: `(a ?? "") >= (b ?? "") ? a : b`.
    private static func later(_ a: String?, _ b: String?) -> String? {
        (a ?? "") >= (b ?? "") ? a : b
    }

    // JS truthiness: null and "" are both "no date".
    private static func earlier(_ a: String?, _ b: String?) -> String? {
        guard let a, !a.isEmpty else { return b }
        guard let b, !b.isEmpty else { return a }
        return a <= b ? a : b
    }

    // Device progress + account progress, line by line. The review schedule (card + last drill)
    // comes from whichever side drilled the line most recently; a line learned on either side
    // stays learned (the earliest date wins); lines on only one side are kept. Trouble spots
    // come, whole, from the side whose `trouble.at` is later (none counts as oldest); a resolved
    // spot stays resolved because resolving leaves a tombstone carrying its `at`. Ties go local.
    static func merge(local: ProgressState, remote: ProgressState) -> ProgressState {
        var lines = remote.lines
        for (key, mine) in local.lines {
            guard let theirs = lines[key] else {
                lines[key] = mine
                continue
            }
            let drilled =
                (mine.lastDrill?.at ?? "") >= (theirs.lastDrill?.at ?? "") ? mine : theirs
            let fresher = (mine.trouble?.at ?? "") >= (theirs.trouble?.at ?? "") ? mine : theirs
            var line = LineProgress(
                learnedAt: earlier(mine.learnedAt, theirs.learnedAt),
                card: drilled.card,
                lastDrill: drilled.lastDrill)
            if let t = fresher.trouble { line.trouble = t }
            lines[key] = line
        }
        let lastOpened: LastOpened?
        if let a = local.lastOpened, let b = remote.lastOpened {
            lastOpened = a.at >= b.at ? a : b
        } else {
            lastOpened = local.lastOpened ?? remote.lastOpened
        }
        // Stars: per opening, the most recent add or remove wins.
        var repertoire = remote.repertoire ?? [:]
        for (slug, mine) in local.repertoire ?? [:] {
            if let theirs = repertoire[slug], mine.at < theirs.at { continue }
            repertoire[slug] = mine
        }
        // The Chess.com link: the later `at` wins, whole (ties go local). When both sides are the
        // same account (`last`, ignoring case), `through` is the later of both, so games already
        // imported on either device aren't counted again; otherwise the winner keeps its own.
        var chesscom = local.chesscom ?? remote.chesscom
        if let c = local.chesscom, let d = remote.chesscom {
            var won = c.at >= d.at ? c : d
            let same = c.last != nil && c.last!.lowercased() == d.last?.lowercased()
            if same { won.through = later(c.through, d.through) }
            chesscom = won
        }
        return stateOf(
            lines, lastOpened, repertoire, chesscom,
            mergePuzzles(local: local.puzzles, remote: remote.puzzles))
    }

    // Whether the account-wide row (last opening, repertoire, Chess.com link) changed.
    static func learnerChanged(_ prev: ProgressState, _ next: ProgressState) -> Bool {
        prev.lastOpened != next.lastOpened || prev.repertoire != next.repertoire
            || prev.chesscom != next.chesscom
    }

    // Keys whose progress changed between two states (for pushing only what changed).
    static func changedKeys(_ prev: ProgressState, _ next: ProgressState) -> [String] {
        next.lines.keys.filter { next.lines[$0] != prev.lines[$0] }.sorted()
    }

    // MARK: - FSRS cards <-> stored cards (lossless: dates as the web's ISO strings)

    static func toCard(_ c: StoredCard) -> Card {
        Card(
            due: ISODate.parse(c.due).map(msRounded) ?? Date(timeIntervalSince1970: 0),
            stability: c.stability,
            difficulty: c.difficulty,
            elapsedDays: Double(c.elapsed_days ?? 0),
            scheduledDays: Double(c.scheduled_days),
            learningSteps: c.learning_steps,
            reps: c.reps,
            lapses: c.lapses,
            state: CardState(rawValue: c.state) ?? .new,
            lastReview: c.last_review.flatMap(ISODate.parse).map(msRounded))
    }

    // `elapsedDays`: ts-fsrs 6 no longer writes `elapsed_days` but carries an old card's value
    // through unchanged, so the previous stored value is kept rather than swift-fsrs's own.
    static func fromCard(_ c: Card, elapsedDays: Int?) -> StoredCard {
        StoredCard(
            due: ISODate.string(msRounded(c.due)),
            stability: c.stability,
            difficulty: c.difficulty,
            elapsed_days: elapsedDays,
            scheduled_days: Int(c.scheduledDays.rounded()),
            reps: c.reps,
            lapses: c.lapses,
            learning_steps: c.learningSteps,
            state: c.state.rawValue,
            last_review: c.lastReview.map { ISODate.string(msRounded($0)) })
    }

    // JS dates are whole milliseconds; keep Swift's doubles on the same grid.
    private static func msRounded(_ d: Date) -> Date {
        Date(timeIntervalSince1970: (d.timeIntervalSince1970 * 1000).rounded() / 1000)
    }
}
