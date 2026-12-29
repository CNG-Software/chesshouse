// Replays fixtures/progress-vectors.json (written by scripts/gen-progress-vectors.ts from
// apps/web/lib/progress.ts) against ProgressRules, so the app and the site agree on grading,
// scheduling, trouble spots, cleaning and merging, and the repertoire drill's picking and matching
// against RepertoireDrill (apps/web/lib/repertoire-drill.ts). Matching (apps/ios/CONTRACT.md): strings,
// ints and bools exactly; stability and difficulty within 1e-6; dates exactly.
import XCTest

@testable import ChesshouseCore

final class ProgressVectorTests: XCTestCase {
    private static let tolerance = 1e-6

    private struct Vectors {
        let cases: [[String: Any]]
    }

    private static func loadVectors() throws -> Vectors {
        // The committed file itself, so the tests can never replay a stale copy.
        let url = RepoFiles.root.appendingPathComponent("fixtures/progress-vectors.json")
        let doc = try XCTUnwrap(
            JSONSerialization.jsonObject(with: Data(contentsOf: url)) as? [String: Any])
        XCTAssertEqual(doc["version"] as? Int, 1)
        return Vectors(cases: try XCTUnwrap(doc["cases"] as? [[String: Any]]))
    }

    private func cases(_ kind: String) throws -> [[String: Any]] {
        let all = try Self.loadVectors().cases.filter { $0["kind"] as? String == kind }
        XCTAssertFalse(all.isEmpty, "no \(kind) vectors")
        return all
    }

    // Decodes a JSON fragment from the fixture into a typed value.
    private func decode<T: Decodable>(_ type: T.Type, _ any: Any?) throws -> T {
        let data = try JSONSerialization.data(
            withJSONObject: any ?? NSNull(), options: [.fragmentsAllowed])
        return try JSONDecoder().decode(T.self, from: data)
    }

    private func json(_ any: Any?) throws -> JSONValue {
        try decode(JSONValue.self, any)
    }

    private func date(_ any: Any?) throws -> Date {
        try XCTUnwrap(ISODate.parse(try XCTUnwrap(any as? String)))
    }

    // MARK: - Matching

    // Every difference between two states, as readable lines (empty = they match).
    private func diff(_ got: ProgressState, _ want: ProgressState) -> [String] {
        var out: [String] = []
        if got.version != want.version { out.append("version \(got.version) != \(want.version)") }
        if got.lastOpened != want.lastOpened {
            out.append(
                "lastOpened \(String(describing: got.lastOpened)) != \(String(describing: want.lastOpened))"
            )
        }
        if got.repertoire != want.repertoire {
            out.append(
                "repertoire \(String(describing: got.repertoire)) != \(String(describing: want.repertoire))"
            )
        }
        if got.chesscom != want.chesscom {
            out.append(
                "chesscom \(String(describing: got.chesscom)) != \(String(describing: want.chesscom))"
            )
        }
        if got.puzzles != want.puzzles {
            out.append(
                "puzzles \(String(describing: got.puzzles)) != \(String(describing: want.puzzles))")
        }
        let keys = Set(got.lines.keys).union(want.lines.keys).sorted()
        for k in keys {
            guard let g = got.lines[k], let w = want.lines[k] else {
                out.append("line \(k): present \(got.lines[k] != nil) != \(want.lines[k] != nil)")
                continue
            }
            if g.learnedAt != w.learnedAt {
                out.append("\(k).learnedAt \(g.learnedAt ?? "nil") != \(w.learnedAt ?? "nil")")
            }
            if g.lastDrill != w.lastDrill {
                out.append(
                    "\(k).lastDrill \(String(describing: g.lastDrill)) != \(String(describing: w.lastDrill))"
                )
            }
            if g.trouble != w.trouble {
                out.append(
                    "\(k).trouble \(String(describing: g.trouble)) != \(String(describing: w.trouble))"
                )
            }
            out += cardDiff(g.card, w.card, k)
        }
        return out
    }

    private func cardDiff(_ g: StoredCard?, _ w: StoredCard?, _ k: String) -> [String] {
        guard let g, let w else {
            return g == nil && w == nil
                ? [] : ["\(k).card \(String(describing: g)) != \(String(describing: w))"]
        }
        var out: [String] = []
        func eq<T: Equatable>(_ name: String, _ a: T, _ b: T) {
            if a != b { out.append("\(k).card.\(name) \(a) != \(b)") }
        }
        eq("due", g.due, w.due)
        eq("last_review", g.last_review, w.last_review)
        eq("elapsed_days", g.elapsed_days, w.elapsed_days)
        eq("scheduled_days", g.scheduled_days, w.scheduled_days)
        eq("reps", g.reps, w.reps)
        eq("lapses", g.lapses, w.lapses)
        eq("learning_steps", g.learning_steps, w.learning_steps)
        eq("state", g.state, w.state)
        if abs(g.stability - w.stability) > Self.tolerance {
            out.append(
                "\(k).card.stability \(g.stability) != \(w.stability) (Δ \(g.stability - w.stability))"
            )
        }
        if abs(g.difficulty - w.difficulty) > Self.tolerance {
            out.append(
                "\(k).card.difficulty \(g.difficulty) != \(w.difficulty) (Δ \(g.difficulty - w.difficulty))"
            )
        }
        return out
    }

    private func expectState(
        _ got: ProgressState, _ want: ProgressState, _ name: String,
        file: StaticString = #filePath, line: UInt = #line
    ) -> Bool {
        let d = diff(got, want)
        if !d.isEmpty {
            XCTFail("\(name):\n  " + d.joined(separator: "\n  "), file: file, line: line)
        }
        return d.isEmpty
    }

    // MARK: - Shape

    // The JSON Swift writes must be the JSON the web writes (key for key, nulls included), or a
    // state saved here would come back different from Supabase. Key order doesn't matter;
    // stability and difficulty match within the tolerance, every other value exactly.
    private func shapeDiff(_ got: Any, _ want: Any, _ path: String) -> [String] {
        switch (got, want) {
        case (let g as [String: Any], let w as [String: Any]):
            var out: [String] = []
            for k in Set(g.keys).union(w.keys).sorted() {
                guard let gv = g[k], let wv = w[k] else {
                    out.append(
                        "\(path).\(k): \(g[k] == nil ? "missing in Swift" : "extra in Swift")")
                    continue
                }
                out += shapeDiff(gv, wv, "\(path).\(k)")
            }
            return out
        case (let g as [Any], let w as [Any]):
            guard g.count == w.count else { return ["\(path): \(g.count) items != \(w.count)"] }
            return zip(g, w).enumerated().flatMap { shapeDiff($1.0, $1.1, "\(path)[\($0)]") }
        case (is NSNull, is NSNull):
            return []
        case (let g as NSNumber, let w as NSNumber):
            if Self.isBool(g) != Self.isBool(w) { return ["\(path): \(g) and \(w) differ in type"] }
            let loose = path.hasSuffix(".stability") || path.hasSuffix(".difficulty")
            let delta = abs(g.doubleValue - w.doubleValue)
            return (loose ? delta <= Self.tolerance : delta == 0) ? [] : ["\(path): \(g) != \(w)"]
        case (let g as String, let w as String):
            return g == w ? [] : ["\(path): \(g) != \(w)"]
        default:
            return ["\(path): \(got) (\(type(of: got))) != \(want) (\(type(of: want)))"]
        }
    }

    // A JSON true or false: Foundation uses one shared NSNumber for each, on Apple platforms and
    // on Linux alike (where CFGetTypeID isn't available).
    private static func isBool(_ n: NSNumber) -> Bool {
        n === NSNumber(value: true) || n === NSNumber(value: false)
    }

    private func expectShape(
        _ got: ProgressState, _ want: Any?, _ name: String,
        file: StaticString = #filePath, line: UInt = #line
    ) throws {
        let encoded = try JSONSerialization.jsonObject(with: JSONEncoder().encode(got))
        let d = shapeDiff(encoded, want ?? NSNull(), "$")
        if !d.isEmpty {
            XCTFail(
                "\(name) (JSON shape):\n  " + d.joined(separator: "\n  "), file: file, line: line)
        }
    }

    // The shape check itself catches drift: a dropped null key, an extra key, a bool for a
    // number, a stability off by more than the tolerance.
    func testShapeCheckCatchesDrift() throws {
        let s = ProgressRules.withDrill(
            .empty, "k", DrillResult(mistakes: 0, revealed: 0),
            now: ISODate.parse("2026-03-01T09:00:00.000Z")!)
        let good = try JSONSerialization.jsonObject(with: JSONEncoder().encode(s)) as! [String: Any]
        XCTAssertEqual(shapeDiff(good, good, "$"), [])
        func mutated(_ f: (inout [String: Any]) -> Void) -> [String: Any] {
            var lines = good["lines"] as! [String: Any]
            var line = lines["k"] as! [String: Any]
            var card = line["card"] as! [String: Any]
            f(&card)
            line["card"] = card
            lines["k"] = line
            var out = good
            out["lines"] = lines
            return out
        }
        let broken: [[String: Any]] = [
            mutated { $0["last_review"] = nil },
            mutated { $0["elapsed_days"] = 0 },
            mutated { $0["reps"] = true },
            mutated { $0["stability"] = ($0["stability"] as! Double) + 1e-5 },
            mutated { $0["due"] = "2026-03-01T09:10:00Z" },
        ]
        for b in broken { XCTAssertFalse(shapeDiff(good, b, "$").isEmpty, "\(b)") }
        XCTAssertEqual(
            shapeDiff(good, mutated { $0["stability"] = ($0["stability"] as! Double) + 1e-7 }, "$"),
            [])
    }

    // MARK: - Kinds

    func testGradeVectors() throws {
        for c in try cases("grade") {
            XCTAssertEqual(
                ProgressRules.gradeFor(
                    mistakes: c["mistakes"] as! Int, revealed: c["revealed"] as! Int),
                c["expect"] as? Int, c["name"] as! String)
        }
    }

    func testParseVectors() throws {
        for c in try cases("parse") {
            let name = c["name"] as! String
            let raw = c["raw"] as? String  // NSNull -> nil
            _ = expectState(
                ProgressRules.parse(raw), try decode(ProgressState.self, c["expect"]), name)
        }
    }

    func testMergeVectors() throws {
        for c in try cases("merge") {
            let name = c["name"] as! String
            let got = ProgressRules.merge(
                local: try decode(ProgressState.self, c["local"]),
                remote: try decode(ProgressState.self, c["remote"]))
            _ = expectState(got, try decode(ProgressState.self, c["expect"]), name)
            try expectShape(got, c["expect"], name)
        }
    }

    func testRowsVectors() throws {
        for c in try cases("rows") {
            let name = c["name"] as! String
            let state = try decode(ProgressState.self, c["state"])
            let rows = try decode([LineRow].self, c["rows"])
            let toRows = state.lines.map { ProgressRules.toRow($0.key, $0.value) }
                .sorted { $0.line_key < $1.line_key }
            XCTAssertEqual(toRows, rows, "\(name): toRow")
            let lastOpened = try decode(LastOpened?.self, c["lastOpened"])
            let repertoire = try decode([String: RepertoireMark]?.self, c["repertoire"])
            let chesscom = try decode(ChessComLink?.self, c["chesscom"])
            _ = expectState(
                ProgressRules.fromRows(
                    rows, lastOpened: lastOpened, repertoire: repertoire, chesscom: chesscom),
                state, "\(name): fromRows")
            // The raw-JSON entry point ProgressSync uses agrees.
            _ = expectState(
                ProgressRules.fromRows(
                    rows, rawLastOpened: try json(c["lastOpened"]),
                    rawRepertoire: try json(c["repertoire"]), rawChessCom: try json(c["chesscom"])),
                state, "\(name): fromRows (raw)")
        }
    }

    func testFromRowsVectors() throws {
        for c in try cases("fromRows") {
            let name = c["name"] as! String
            let rows = try decode([LineRow].self, c["rows"])
            let got = ProgressRules.fromRows(
                rows, rawLastOpened: try json(c["lastOpened"]),
                rawRepertoire: try json(c["repertoire"]), rawChessCom: try json(c["chesscom"]))
            _ = expectState(got, try decode(ProgressState.self, c["expect"]), name)
        }
    }

    func testSequenceVectors() throws {
        for c in try cases("sequence") {
            let name = c["name"] as! String
            var s = try decode(ProgressState.self, c["start"])
            for op in c["ops"] as! [[String: Any]] {
                let at = try date(op["at"])
                switch op["op"] as! String {
                case "drill":
                    let r = op["result"] as! [String: Any]
                    s = ProgressRules.withDrill(
                        s, op["key"] as! String,
                        DrillResult(
                            mistakes: r["mistakes"] as! Int, revealed: r["revealed"] as! Int,
                            missed: try decode([MoveRef].self, r["missed"] ?? []),
                            played: try decode([MoveRef].self, r["played"] ?? [])),
                        now: at)
                case "practice":
                    let r = op["result"] as! [String: Any]
                    s = ProgressRules.withPractice(
                        s, op["key"] as! String,
                        PracticeResult(
                            missed: try decode([MoveRef].self, r["missed"]),
                            played: try decode([MoveRef].self, r["played"])),
                        now: at)
                case "learned":
                    s = ProgressRules.withLearned(s, op["key"] as! String, now: at)
                case "opened":
                    s = ProgressRules.withOpened(s, op["slug"] as! String, now: at)
                case "repertoire":
                    s = ProgressRules.withRepertoire(
                        s, op["slug"] as! String, on: op["on"] as! Bool, now: at)
                case "dropTrouble":
                    s = ProgressRules.withoutTrouble(
                        s, op["key"] as! String, ply: op["ply"] as! Int, now: at)
                case "chesscom":
                    s = ProgressRules.withChessCom(s, op["username"] as? String, now: at)
                case "gameHoles":
                    s = ProgressRules.withGameHoles(
                        s, try decode([HoleSpot].self, op["spots"]),
                        through: op["through"] as! String, now: at)
                case let other:
                    XCTFail("\(name): unknown op \(other)")
                }
            }
            _ = expectState(s, try decode(ProgressState.self, c["expect"]), name)
            try expectShape(s, c["expect"], name)
            for check in c["checks"] as? [[String: Any]] ?? [] {
                try runCheck(check, s, name)
            }
        }
    }

    private func runCheck(_ check: [String: Any], _ s: ProgressState, _ name: String) throws {
        let at = try date(check["at"])
        let label = "\(name) @ \(check["at"] as! String)"
        if let want = check["dueKeys"] as? [String] {
            XCTAssertEqual(ProgressRules.dueKeys(s, now: at), want, "\(label): dueKeys")
        }
        if let want = check["upcomingDue"] as? [String] {
            XCTAssertEqual(
                ProgressRules.upcomingDue(s, now: at, limit: want.count).map(ISODate.string), want,
                "\(label): upcomingDue")
        }
        if let raw = check["troubleSpots"] as? [[String: Any]] {
            let want = try raw.map { t in
                TroubleSpot(
                    key: t["key"] as! String, ply: t["ply"] as! Int,
                    mark: try decode(TroubleMark.self, t["mark"]))
            }
            XCTAssertEqual(ProgressRules.troubleSpots(s), want, "\(label): troubleSpots")
        }
        for (key, raw) in check["status"] as? [String: [String: Any]] ?? [:] {
            let want: LineStatus
            switch raw["kind"] as! String {
            case "new": want = .new
            case "due": want = .due(since: try date(raw["date"]))
            default:
                want = .scheduled(
                    due: try date(raw["date"]),
                    state: raw["state"] as? String == "learning" ? .learning : .review)
            }
            XCTAssertEqual(
                ProgressRules.statusOf(s.lines[key], now: at), want, "\(label): status \(key)")
        }
    }

    // lineWeight, pickLine (through pickKey: `rand` returns the listed values in order, and must
    // be called exactly that often) and continuation (as line indices).
    func testRepertoireVectors() throws {
        var seen: Set<String> = []
        for c in try cases("repertoire") {
            let name = c["name"] as! String
            let fn = c["fn"] as! String
            seen.insert(fn)
            switch fn {
            case "lineWeight":
                XCTAssertEqual(
                    RepertoireDrill.lineWeight(
                        try decode(ProgressState.self, c["state"]), c["key"] as! String,
                        now: try date(c["at"])),
                    c["expect"] as? Int, name)
            case "pickLine":
                let rands = (c["rand"] as! [Any]).map { ($0 as! NSNumber).doubleValue }
                var used = 0
                let got = RepertoireDrill.pickKey(
                    c["keys"] as! [String], state: try decode(ProgressState.self, c["state"]),
                    now: try date(c["at"]),
                    rand: {
                        defer { used += 1 }
                        return used < rands.count ? rands[used] : .nan
                    },
                    avoid: c["avoid"] as? String)
                XCTAssertEqual(got, c["expect"] as? String, name)
                XCTAssertEqual(used, rands.count, "\(name): rand calls")
            case "continuation":
                XCTAssertEqual(
                    RepertoireDrill.continuationIndex(
                        c["lines"] as! [[String]], played: c["played"] as! [String],
                        uci: c["uci"] as! String),
                    c["expect"] as? Int, name)
            default:
                XCTFail("\(name): unknown fn \(fn)")
            }
        }
        XCTAssertEqual(seen, ["lineWeight", "pickLine", "continuation"])
    }

    // Every case in the file is of a kind replayed above, or (the "Your games" analysis, record,
    // replay, row boards, lines, move verdicts and opening names) in GameInsightsVectorTests,
    // GameReplayVectorTests and GameAnalysisVectorTests; the puzzle kinds in PuzzleVectorTests.
    func testEveryVectorKindIsReplayed() throws {
        let known: Set = [
            "grade", "parse", "merge", "rows", "fromRows", "sequence", "repertoire",
            "movetext", "resultOf", "verdict", "summarise", "newHoleSpots", "replay", "line",
            "moveVerdict", "evalText", "opening", "record", "thumb",
            "puzzle", "puzzlePick", "puzzleCounts", "puzzleDue", "puzzleRows",
        ]
        let all = try Self.loadVectors().cases
        XCTAssertGreaterThan(all.count, 0)
        for c in all {
            XCTAssertTrue(
                known.contains(c["kind"] as? String ?? ""), "unreplayed: \(c["name"] ?? "?")")
        }
        print("progress vectors: \(all.count) cases")
    }
}
