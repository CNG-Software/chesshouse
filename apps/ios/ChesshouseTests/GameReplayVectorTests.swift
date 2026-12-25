// Replays the "replay", "line" and "thumb" kinds of fixtures/progress-vectors.json (written by
// scripts/gen-progress-vectors.ts from apps/web/lib/game-replay.ts and cloud-eval.ts, which play
// the moves through chess.js) against GameReplay, the app's one piece of chess-rule code. Each
// ply must give the same UCI, the same piece placement and the same EPD (FEN fields 1-4, with
// chess.js's en-passant convention: the square only when a pawn can take there), and an
// unreadable game must give nil. A Lichess line must come back as the same standard UCI and SAN
// (check signs, "=Q", castling from king-takes-rook), or nil at the same moves.
import XCTest

@testable import ChesshouseCore

final class GameReplayVectorTests: XCTestCase {
    private struct Expected: Decodable, Equatable {
        let uci: String
        let placement: String
        let epd: String?  // older fixtures had none
    }

    private struct ExpectedLine: Decodable, Equatable {
        let ucis: [String]
        let sans: [String]
    }

    private func cases(_ kind: String = "replay") throws -> [[String: Any]] {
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

    func testReplayVectors() throws {
        for c in try cases() {
            let name = c["name"] as? String ?? "?"
            let sans = try decode([String].self, c["sans"])
            let want = try decode([Expected]?.self, c["expect"])
            XCTAssertTrue(
                want?.allSatisfy { $0.epd != nil } ?? true, "\(name): the vector has no epd")
            let got = GameReplay.replay(sans).map { plies in
                plies.map { Expected(uci: $0.uci, placement: placement($0.fen), epd: $0.epd) }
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

    func testLineVectors() throws {
        for c in try cases("line") {
            let name = c["name"] as? String ?? "?"
            let sans = try decode([String].self, c["sans"])
            let ucis = try decode([String].self, c["ucis"])
            let want = try decode(ExpectedLine?.self, c["expect"])
            let got = GameReplay.line(after: sans, ucis: ucis).map {
                ExpectedLine(ucis: $0.ucis, sans: $0.sans)
            }
            XCTAssertEqual(got, want, name)
        }
    }

    func testThumbVectors() throws {
        for c in try cases("thumb") {
            let name = c["name"] as? String ?? "?"
            for k in ["total", "leftPly", "namedPly", "expect"] {
                XCTAssertNotNil(c[k], "\(name): no \(k)")
            }
            let got = GameReplay.thumbPly(
                total: try decode(Int.self, c["total"]),
                leftPly: try decode(Int?.self, c["leftPly"]),
                namedPly: try decode(Int?.self, c["namedPly"]))
            XCTAssertEqual(got, try decode(Int.self, c["expect"]), name)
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

    private func moves(_ s: String) -> [String] { s.split(separator: " ").map(String.init) }

    // chess.js writes the en-passant square only when a pawn can take there.
    func testEnPassantSquareOnlyWhenCapturable() {
        XCTAssertEqual(last("e4")?.epd, "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq -")
        XCTAssertEqual(
            last("e4 a6 e5 d5")?.epd, "rnbqkbnr/1pp1pppp/p7/3pP3/8/8/PPPP1PPP/RNBQKBNR w KQkq d6")
        XCTAssertEqual(
            last("e4 a6 e5 d5")?.fen,
            "rnbqkbnr/1pp1pppp/p7/3pP3/8/8/PPPP1PPP/RNBQKBNR w KQkq d6 0 3")
    }

    // Lichess writes castling as the king taking its own rook; the line comes back standard.
    func testLineReadsKingTakesRookAsCastling() {
        let got = GameReplay.line(
            after: moves("e4 e5 Nf3 Nc6 Bc4 Bc5"), ucis: ["e1h1", "g8f6", "d2d3"])
        XCTAssertEqual(got?.ucis, ["e1g1", "g8f6", "d2d3"])
        XCTAssertEqual(got?.sans, ["O-O", "Nf6", "d3"])
        XCTAssertEqual(
            GameReplay.line(after: moves("e4 e5 Nf3 Nc6 Bc4 Bc5"), ucis: ["e1g1"])?.sans, ["O-O"])
    }

    func testLineWritesCheckMateAndPromotion() {
        XCTAssertEqual(
            GameReplay.line(after: moves("e4 e5 Bc4 Nc6 Qh5 Nf6"), ucis: ["h5f7"])?.sans,
            ["Qxf7#"])
        XCTAssertEqual(
            GameReplay.line(after: moves("e4 f5"), ucis: ["d1h5"])?.sans, ["Qh5+"])
        let promo = moves("h4 g5 hxg5 Nf6 gxf6 Bg7 fxg7 a6")
        // The queen on h8 mates along the empty back rank.
        XCTAssertEqual(GameReplay.line(after: promo, ucis: ["g7h8q"])?.sans, ["gxh8=Q#"])
        XCTAssertEqual(GameReplay.line(after: promo, ucis: ["g7h8n"])?.sans, ["gxh8=N"])
        XCTAssertNil(GameReplay.line(after: promo, ucis: ["g7h8"]))  // no piece chosen
        XCTAssertNil(GameReplay.line(after: [], ucis: ["e2e4q"]))  // a stray letter
        XCTAssertNil(GameReplay.line(after: [], ucis: ["e2e4", "e2e4"]))
        XCTAssertEqual(GameReplay.line(after: [], ucis: [])?.sans, [])
    }

    func testUnreadableMovesGiveNil() {
        XCTAssertNil(last("e4 e5 Nf6"))  // no white knight reaches f6
        XCTAssertNil(last("e4 e5 Ke2 Ke7 O-O"))  // the king has moved
        XCTAssertNil(last("e4 --"))
        XCTAssertNil(last("e5"))
    }
}
