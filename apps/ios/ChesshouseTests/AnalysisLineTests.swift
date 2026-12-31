// The Analysis board's line of moves against apps/web/lib/analysis.ts: the "line" cases of
// fixtures/analysis-vectors.json, one expected state after every move played or step taken.
import XCTest

@testable import ChesshouseCore

// The cases of one kind in fixtures/analysis-vectors.json.
enum AnalysisVectors {
    static func cases<T: Decodable>(_ kind: String, as type: T.Type) throws -> [T] {
        let url = RepoFiles.root.appendingPathComponent("fixtures/analysis-vectors.json")
        let doc = try XCTUnwrap(
            JSONSerialization.jsonObject(with: Data(contentsOf: url)) as? [String: Any])
        let found = try XCTUnwrap(doc["cases"] as? [[String: Any]])
            .filter { $0["kind"] as? String == kind }
        XCTAssertFalse(found.isEmpty, "no \(kind) vectors")
        return try JSONDecoder().decode(
            [T].self, from: JSONSerialization.data(withJSONObject: found))
    }
}

final class AnalysisLineTests: XCTestCase {
    private struct Line: Decodable {
        struct Op: Decodable {
            let play: String?
            let to: Int?
        }
        struct State: Decodable, Equatable {
            let ok: Bool
            let at: Int
            let fen: String
            let sans: [String]
        }
        let name: String
        let start: String
        let ops: [Op]
        let expect: [State]
    }

    func testLines() throws {
        for c in try AnalysisVectors.cases("line", as: Line.self) {
            var line = AnalysisLine(start: c.start)
            XCTAssertEqual(c.ops.count, c.expect.count, c.name)
            for (i, (op, want)) in zip(c.ops, c.expect).enumerated() {
                let next =
                    try op.to.map { line.stepped(to: $0) }
                    ?? line.played(uci: XCTUnwrap(op.play, c.name))
                line = next ?? line
                let got = Line.State(
                    ok: next != nil, at: line.at, fen: line.fen, sans: line.moves.map(\.san))
                XCTAssertEqual(got, want, "\(c.name), step \(i)")
            }
        }
    }

    func testStartsFromTheUsualPosition() {
        XCTAssertEqual(AnalysisLine().fen, GameReplay.startFen)
        XCTAssertNil(AnalysisLine(start: "nonsense").played(uci: "e2e4"))
    }
}
