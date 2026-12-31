// The position editor's rules against apps/web/lib/position-edit.ts: the "drafts" cases of
// fixtures/analysis-vectors.json, the state at first and after every change.
import XCTest

@testable import ChesshouseCore

final class PositionDraftTests: XCTestCase {
    private struct Draft: Decodable {
        struct Read: Decodable {
            let placement: String
            let fromBlack: Bool
            let sure: [String: Double]  // by square; 1 on the others
        }
        // One change: `put` with `at`, or one of the others alone.
        struct Op: Decodable {
            let put: String?
            let at: Int?
            let checked: Int?
            let toggle: String?
            let turn: Side?
            let `do`: String?
        }
        struct State: Decodable, Equatable {
            let fen: String
            let orientation: Side
            let unsure: [Int]
            let rights: String  // the ones offered, each with "+" (on) or "-"
            let problem: String?
        }
        let name: String
        let read: Read?
        let fen: String?
        let orientation: Side?
        let ops: [Op]
        let expect: [State]
    }

    private func state(_ d: PositionDraft) -> Draft.State {
        Draft.State(
            fen: d.fen, orientation: d.orientation, unsure: d.unsure.sorted(),
            rights: d.possibleRights.map { "\($0)\(d.allows($0) ? "+" : "-")" }.joined(),
            problem: d.problem?.rawValue)
    }

    private func start(_ c: Draft) throws -> PositionDraft {
        guard let read = c.read else {
            return PositionDraft(
                fen: try XCTUnwrap(c.fen, c.name),
                orientation: try XCTUnwrap(c.orientation, c.name))
        }
        return PositionDraft(
            read: BoardRead(
                found: true, corners: [], placement: read.placement, fromBlack: read.fromBlack,
                sure: (0..<64).map { read.sure["\($0)"] ?? 1 }, reliable: false))
    }

    private func change(_ d: inout PositionDraft, _ op: Draft.Op, _ name: String) throws {
        if let put = op.put {
            let key = put.isEmpty ? nil : (put == put.uppercased() ? "w" : "b") + put.uppercased()
            d.put(key, at: try XCTUnwrap(op.at, name))
        } else if let i = op.checked {
            d.checked(i)
        } else if let right = op.toggle?.first {
            d.allow(right, !d.allows(right))
        } else if let turn = op.turn {
            d.turn = turn
        } else {
            switch op.do {
            case "turnAround": d.turnAround()
            case "flip": d.flip()
            case "clear": d.clear()
            case "start": d.setUpStart()
            default: XCTFail("\(name): a change this test doesn't know")
            }
        }
    }

    func testDrafts() throws {
        for c in try AnalysisVectors.cases("drafts", as: Draft.self) {
            var draft = try start(c)
            XCTAssertEqual(c.expect.count, c.ops.count + 1, c.name)
            XCTAssertEqual(state(draft), c.expect.first, "\(c.name), at first")
            for (i, (op, want)) in zip(c.ops, c.expect.dropFirst()).enumerated() {
                try change(&draft, op, c.name)
                XCTAssertEqual(state(draft), want, "\(c.name), change \(i)")
            }
        }
    }

    // A read's `sure` has one number for each square in the cells' order, and squares go by name
    // on the board.
    func testSquares() {
        XCTAssertEqual([0, 7, 56, 63].map(PositionDraft.square), ["a8", "h8", "a1", "h1"])
        for i in 0..<64 { XCTAssertEqual(PositionDraft.index(PositionDraft.square(i)), i) }
        XCTAssertNil(PositionDraft.index("i9"))
        for side in [Side.white, .black] {
            for i in 0..<64 {
                let cell = Squares.cell(PositionDraft.square(i), side)
                XCTAssertEqual(cell.map { $0.y * 8 + $0.x }, side == .white ? i : 63 - i)
            }
        }
    }
}
