// Replays the "replay" kind of fixtures/progress-vectors.json (written by
// scripts/gen-progress-vectors.ts from apps/web/lib/game-replay.ts, which plays the moves
// through chess.js) against GameReplay, the app's one piece of chess-rule code. Each ply must
// give the same UCI and the same piece placement (FEN's first field; the castling and en-passant
// fields differ between implementations by design), and an unreadable game must give nil.
import XCTest

@testable import ChesshouseCore

final class GameReplayVectorTests: XCTestCase {
    private struct Expected: Decodable, Equatable {
        let uci: String
        let placement: String
    }

    private func cases() throws -> [[String: Any]] {
        let url = RepoFiles.root.appendingPathComponent("fixtures/progress-vectors.json")
        let doc = try XCTUnwrap(
            JSONSerialization.jsonObject(with: Data(contentsOf: url)) as? [String: Any])
        let all = try XCTUnwrap(doc["cases"] as? [[String: Any]])
            .filter { $0["kind"] as? String == "replay" }
        XCTAssertFalse(all.isEmpty, "no replay vectors")
        return all
    }

    private func decode<T: Decodable>(_ type: T.Type, _ any: Any?) throws -> T {
        let data = try JSONSerialization.data(
            withJSONObject: any ?? NSNull(), options: [.fragmentsAllowed])
        return try JSONDecoder().decode(T.self, from: data)
    }

    func testReplayVectors() throws {
        for c in try cases() {
            let name = c["name"] as? String ?? "?"
            let sans = try decode([String].self, c["sans"])
            let want = try decode([Expected]?.self, c["expect"])
            let got = GameReplay.replay(sans).map { plies in
                plies.map { Expected(uci: $0.uci, placement: placement($0.fen)) }
            }
            guard let want else {
                XCTAssertNil(got, "\(name): should be unreadable")
                continue
            }
            guard let got else {
                XCTFail("\(name): couldn't be replayed")
                continue
            }
            XCTAssertEqual(got.count, want.count, name)
            // The first ply that differs, so a failure says where.
            if let i = zip(got, want).enumerated().first(where: { $0.element.0 != $0.element.1 })?
                .offset
            {
                XCTFail("\(name): ply \(i) (\(sans[i])): got \(got[i]), want \(want[i])")
            }
        }
    }

    private func placement(_ fen: String) -> String {
        String(fen.split(separator: " ").first ?? "")
    }

    // MARK: - Hand-made checks (the vectors are the proof; these say what broke)

    private func last(_ sans: String) -> ReplayPly? {
        GameReplay.replay(sans.split(separator: " ").map(String.init))?.last
    }

    func testCastlingMovesTheRook() {
        let p = last("e4 e5 Nf3 Nc6 Bc4 Bc5 O-O")
        XCTAssertEqual(p?.uci, "e1g1")
        XCTAssertEqual(
            p.map { placement($0.fen) }, "r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQ1RK1")
    }

    func testEnPassantRemovesThePawn() {
        let p = last("e4 a6 e5 d5 exd6")
        XCTAssertEqual(p?.uci, "e5d6")
        XCTAssertEqual(
            p.map { placement($0.fen) }, "rnbqkbnr/1pp1pppp/p2P4/8/8/8/PPPP1PPP/RNBQKBNR")
    }

    func testUnderpromotionWithCapture() {
        let p = last("h4 g5 hxg5 Nf6 gxf6 Bg7 fxg7 a6 gxh8=N")
        XCTAssertEqual(p?.uci, "g7h8n")
        XCTAssertEqual(p.map { placement($0.fen) }, "rnbqk2N/1ppppp1p/p7/8/8/8/PPPPPPP1/RNBQKBNR")
    }

    // After 1.e4 e5 2.Nf3 Nc6 3.Bb5 Nge7 is plain "Ne7"? No: the c6 knight isn't pinned there,
    // so both knights reach e7 and SAN needs "Nge7"; plain "Ne7" is ambiguous.
    func testDisambiguation() {
        XCTAssertEqual(last("e4 e5 Nf3 Nc6 Bb5 Nge7")?.uci, "g8e7")
        XCTAssertNil(last("e4 e5 Nf3 Nc6 Bb5 Ne7"))
    }

    // With the c3 knight pinned by Bb4, "Ne2" is the g1 knight's only move and needs no letter;
    // "Nge2" is over-disambiguated, which chess.js's strict parser refuses too.
    func testAPinRemovesTheAmbiguity() {
        XCTAssertEqual(last("d4 e6 c3 Bb4 Nd2 d6 Ngf3")?.uci, "g1f3")
        XCTAssertEqual(last("e4 e6 d4 Bb4 Nc3 d6 Ne2")?.uci, "g1e2")
        XCTAssertNil(last("e4 e6 d4 Bb4 Nc3 d6 Nge2"))
    }

    func testUnreadableMovesGiveNil() {
        XCTAssertNil(last("e4 e5 Nf6"))  // no white knight reaches f6
        XCTAssertNil(last("e4 e5 Ke2 Ke7 O-O"))  // the king has moved
        XCTAssertNil(last("e4 --"))
        XCTAssertNil(last("e5"))
    }
}
