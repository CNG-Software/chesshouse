// Replays the "moveVerdict", "evalText" and "opening" kinds of fixtures/progress-vectors.json
// (written by scripts/gen-progress-vectors.ts from apps/web/lib/move-verdict.ts and
// opening-names.ts) against MoveVerdicts and OpeningNames. Verdicts and texts must match
// exactly, chances within 1e-9; names and plies exactly, read from the catalog-names.json that
// `pnpm --filter @chesshouse/ios generate` exports.
import XCTest

@testable import ChesshouseCore

final class GameAnalysisVectorTests: XCTestCase {
    private func cases(_ kind: String) throws -> [[String: Any]] {
        let url = RepoFiles.root.appendingPathComponent("fixtures/progress-vectors.json")
        let doc = try XCTUnwrap(
            JSONSerialization.jsonObject(with: Data(contentsOf: url)) as? [String: Any])
        let all = try XCTUnwrap(doc["cases"] as? [[String: Any]])
            .filter { $0["kind"] as? String == kind }
        XCTAssertFalse(all.isEmpty, "no \(kind) vectors")
        return all
    }

    private func decode<T: Decodable>(_ type: T.Type, _ any: Any?) throws -> T {
        let data = try JSONSerialization.data(
            withJSONObject: any ?? NSNull(), options: [.fragmentsAllowed])
        return try JSONDecoder().decode(T.self, from: data)
    }

    // MARK: - Move verdicts

    private struct VerdictInput: Decodable {
        let before: CloudEval?
        let after: CloudEval?
        let playedUci: String
        let mover: Side
        let book: Bool
    }

    func testMoveVerdictVectors() throws {
        for c in try cases("moveVerdict") {
            let name = c["name"] as? String ?? "?"
            let i = try decode(VerdictInput.self, c["input"])
            let expect = try XCTUnwrap(c["expect"] as? [String: Any], name)
            var seen: Set<String> = []
            // Every case pins both the verdict and the drop.
            XCTAssertTrue(expect.keys.contains("verdict"), "\(name): no verdict expected")
            XCTAssertTrue(expect.keys.contains("lost"), "\(name): no lost expected")
            if expect.keys.contains("verdict") {
                seen.insert("verdict")
                let want = try decode(String?.self, expect["verdict"])
                let got = MoveVerdicts.verdict(
                    before: i.before, after: i.after, playedUci: i.playedUci, mover: i.mover,
                    book: i.book)
                XCTAssertEqual(got?.rawValue, want, "\(name): verdict")
            }
            if expect.keys.contains("lost") {
                seen.insert("lost")
                let want = try decode(Double?.self, expect["lost"])
                let got = MoveVerdicts.chanceLost(
                    before: i.before, after: i.after, playedUci: i.playedUci, mover: i.mover)
                close(got, want, "\(name): lost")
            }
            // The winning chance before's best line gives the mover (absent without `before`).
            if expect.keys.contains("chance") {
                seen.insert("chance")
                let want = try decode(Double?.self, expect["chance"])
                let got = i.before?.lines.first.map { MoveVerdicts.winChance($0, i.mover) }
                close(got, want, "\(name): chance")
            } else {
                XCTAssertNil(i.before?.lines.first, "\(name): no chance expected")
            }
            // A new expectation in the fixture must not pass unchecked.
            XCTAssertEqual(Set(expect.keys), seen, "\(name): unchecked expectations")
        }
    }

    private func close(_ got: Double?, _ want: Double?, _ what: String) {
        switch (got, want) {
        case (nil, nil): break
        case (let g?, let w?): XCTAssertEqual(g, w, accuracy: 1e-9, what)
        default:
            XCTFail("\(what): got \(String(describing: got)), want \(String(describing: want))")
        }
    }

    func testEvalTextVectors() throws {
        for c in try cases("evalText") {
            let name = c["name"] as? String ?? "?"
            let line = try decode(EvalLine.self, c["line"])
            let want = try XCTUnwrap(c["expect"] as? String, "\(name): no expected text")
            XCTAssertEqual(MoveVerdicts.evalText(line), want, name)
        }
    }

    // MARK: - Opening names

    private struct Named: Decodable, Equatable {
        let name: String
        let ply: Int
    }

    static let catalogNames = RepoFiles.root.appendingPathComponent(
        "apps/ios/Chesshouse/Resources/Generated/catalog-names.json")

    func testOpeningVectors() throws {
        let names = try XCTUnwrap(
            OpeningNames.load(Self.catalogNames),
            "catalog-names.json is missing: run pnpm --filter @chesshouse/ios generate")
        XCTAssertGreaterThan(names.names.count, 3000)
        for c in try cases("opening") {
            let name = c["name"] as? String ?? "?"
            let sans = try decode([String].self, c["sans"])
            let upTo = c["upTo"] as? Int
            let want = try decode(Named?.self, c["expect"])
            let plies = try XCTUnwrap(GameReplay.replay(sans), "\(name): couldn't be replayed")
            let got = names.openingOf(plies: plies, upTo: upTo).map {
                Named(name: $0.name, ply: $0.ply)
            }
            XCTAssertEqual(got, want, name)
        }
    }

    // MARK: - Hand-made checks

    private func moves(_ s: String) -> [String] { s.split(separator: " ").map(String.init) }

    private func line(_ cp: Double? = nil, mate: Int? = nil, _ ucis: [String] = ["e2e4"])
        -> EvalLine
    {
        EvalLine(ucis: ucis, cp: cp, mate: mate)
    }

    func testWinChanceIsFromTheSidesView() {
        XCTAssertEqual(MoveVerdicts.winChance(line(0), .white), 0.5, accuracy: 1e-12)
        XCTAssertEqual(
            MoveVerdicts.winChance(line(100), .white) + MoveVerdicts.winChance(line(100), .black),
            1, accuracy: 1e-12)
        XCTAssertEqual(MoveVerdicts.winChance(line(mate: 3), .white), 1)
        XCTAssertEqual(MoveVerdicts.winChance(line(mate: 3), .black), 0)
        XCTAssertEqual(MoveVerdicts.winChance(line(mate: -2), .black), 1)
    }

    // The vectors stop just short of and just past each edge (exp() can differ by a bit across
    // platforms), so they can't tell >= from >. These pin the edges themselves.
    func testBandEdgesBelongToTheWorseBand() {
        XCTAssertEqual(MoveVerdicts.band(drop: 0.15), .blunder)
        XCTAssertEqual(MoveVerdicts.band(drop: 0.10), .mistake)
        XCTAssertEqual(MoveVerdicts.band(drop: 0.05), .inaccuracy)
        XCTAssertEqual(MoveVerdicts.band(drop: 0.15.nextDown), .mistake)
        XCTAssertEqual(MoveVerdicts.band(drop: 0.10.nextDown), .inaccuracy)
        XCTAssertEqual(MoveVerdicts.band(drop: 0.05.nextDown), .good)
        XCTAssertEqual(MoveVerdicts.band(drop: 0), .good)
        XCTAssertEqual(MoveVerdicts.band(drop: 1), .blunder)
    }

    func testBookAndBestComeFirst() {
        let before = CloudEval(depth: 30, lines: [line(30, ["e2e4"]), line(-200, ["g2g4"])])
        XCTAssertEqual(
            MoveVerdicts.verdict(
                before: before, after: nil, playedUci: "g2g4", mover: .white, book: true), .book)
        XCTAssertEqual(
            MoveVerdicts.verdict(
                before: before, after: nil, playedUci: "e2e4", mover: .white, book: false), .best)
        XCTAssertEqual(
            MoveVerdicts.verdict(
                before: before, after: nil, playedUci: "g2g4", mover: .white, book: false),
            .blunder)
        XCTAssertNil(
            MoveVerdicts.verdict(
                before: before, after: nil, playedUci: "a2a3", mover: .white, book: false))
        XCTAssertNil(
            MoveVerdicts.verdict(
                before: nil, after: before, playedUci: "a2a3", mover: .white, book: false))
    }

    func testOpeningNamesTakeTheDeepestNamedPosition() throws {
        let names = try XCTUnwrap(OpeningNames.load(Self.catalogNames))
        let plies = try XCTUnwrap(GameReplay.replay(["e4", "c5", "Nf3", "d6", "a3", "a6"]))
        let got = try XCTUnwrap(names.openingOf(plies: plies))
        XCTAssertTrue(got.name.hasPrefix("Sicilian Defense"), got.name)
        XCTAssertLessThanOrEqual(got.ply, 5)
        XCTAssertEqual(names.openingOf(plies: plies, upTo: 1)?.ply, 1)
        XCTAssertNil(names.openingOf(plies: plies, upTo: 0))
        XCTAssertEqual(
            OpeningNames.family(of: "Sicilian Defense: Najdorf Variation"), "Sicilian Defense")
        XCTAssertEqual(OpeningNames.family(of: "Van Geet Opening"), "Van Geet Opening")
    }

    // Naming a game replays it; the list names every loaded game, so it must stay cheap.
    func testReplayIsFastEnoughToNameThousandsOfGames() throws {
        // Morphy's Opera Game, 33 plies.
        let sans = moves(
            "e4 e5 Nf3 d6 d4 Bg4 dxe5 Bxf3 Qxf3 dxe5 Bc4 Nf6 Qb3 Qe7 Nc3 c6 Bg5 b5 Nxb5 cxb5 "
                + "Bxb5+ Nbd7 O-O-O Rd8 Rxd7 Rxd7 Rd1 Qe6 Bxd7+ Nxd7 Qb8+ Nxb8 Rd8#")
        // The fastest of five rounds, so a busy machine can't fail the test.
        let perGame = (0..<5).map { _ in
            let start = Date()
            for _ in 0..<20 { XCTAssertNotNil(GameReplay.replay(sans)) }
            return Date().timeIntervalSince(start) / 20
        }.min()!
        print("replay: \(Int(perGame * 1_000_000)) µs per 33-ply game")
        // About 2 ms in a debug build on a Mac; 10 ms leaves room for a slow CI runner while
        // still catching a return to scanning every move's legality.
        XCTAssertLessThan(perGame, 0.010)
    }
}
