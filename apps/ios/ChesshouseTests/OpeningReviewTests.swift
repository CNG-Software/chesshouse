// OpeningReview: where "Previous mistake" and "Next mistake" go, when the viewer may say that
// Lichess has no more evaluations, and that a clean opening is never claimed past what was judged.
import XCTest

@testable import ChesshouseCore

final class OpeningReviewTests: XCTestCase {
    func testTheMistakeButtons() {
        let slips = [4, 10, 14]
        XCTAssertEqual(OpeningReview.next(slips, from: 0, asked: false), 4)
        // The viewer opened on a mistake: ask about it first, then go on.
        XCTAssertEqual(OpeningReview.next(slips, from: 4, asked: false), 4)
        XCTAssertEqual(OpeningReview.next(slips, from: 4, asked: true), 10)
        XCTAssertNil(OpeningReview.next(slips, from: 14, asked: true))
        XCTAssertNil(OpeningReview.next([], from: 0, asked: false))
        XCTAssertEqual(OpeningReview.previous(slips, from: 80), 14)
        XCTAssertEqual(OpeningReview.previous(slips, from: 11), 10)
        XCTAssertEqual(OpeningReview.previous(slips, from: 10), 4)
        XCTAssertNil(OpeningReview.previous(slips, from: 4))
    }

    // Positions 0..<known evaluated, `none` answered with a 404, the rest not known.
    private func answers(_ known: Int, _ none: [Int]) -> (Int) -> OpeningReview.Answer? {
        { $0 < known ? .evaluated : none.contains($0) ? OpeningReview.Answer.none : nil }
    }

    private let looking = "Looking up evaluations…"

    private func coverage(_ known: Int, _ none: [Int], total: Int, over: Bool = false)
        -> OpeningReview.Coverage
    {
        OpeningReview.coverage(
            total: total, swept: 31, over: over, waiting: .loading, answer: answers(known, none))
    }

    func testRunsOutOnlyWhenLichessSaidSo() {
        let out = coverage(18, [18, 19, 20], total: 80)
        XCTAssertEqual(out.note, "Lichess has no evaluations after move 9.")
        XCTAssertTrue(out.settled)
        XCTAssertEqual(
            coverage(19, [19, 20, 21], total: 80).note, "Lichess has no evaluations after move 9.")
        // Two misses (still asking), or a failed one between them: the note only says it is looking.
        for none in [[18, 19], [18, 20], []] {
            XCTAssertEqual(
                coverage(18, none, total: 80), .init(note: looking, settled: false))
        }
        // Only two positions are left and neither has one.
        XCTAssertEqual(
            coverage(18, [18, 19], total: 19).note, "Lichess has no evaluations after move 9.")
        XCTAssertEqual(coverage(21, [], total: 20), .init(note: nil, settled: true))
    }

    // The learner jumped to the end of a 20-ply game while the opening was still being looked up:
    // the evaluation of the last position says nothing about the gap before it.
    func testAnEvaluationFurtherOnDoesNotSettleTheGapBeforeIt() {
        let some: Set<Int> = [0, 1, 2, 19, 20]
        let c = OpeningReview.coverage(total: 20, swept: 31, over: false, waiting: .loading) {
            some.contains($0) ? .evaluated : nil
        }
        XCTAssertEqual(c, .init(note: looking, settled: false))
        // The same with three misses after a later position: a claim about there, not the opening.
        let far = OpeningReview.coverage(total: 80, swept: 31, over: false, waiting: .loading) {
            some.contains($0)
                ? .evaluated : (21...23).contains($0) ? OpeningReview.Answer.none : nil
        }
        XCTAssertEqual(far, .init(note: looking, settled: false))
        // The sweep stopped at three misses: over, whatever was evaluated further on.
        let done = OpeningReview.coverage(total: 80, swept: 31, over: false, waiting: .loading) {
            $0 < 9 || $0 == 40 ? .evaluated : $0 < 12 ? OpeningReview.Answer.none : nil
        }
        XCTAssertTrue(done.settled)
    }

    // The mistake buttons are off then, and the note says why.
    func testTheNoteSaysWhatItIsWaitingFor() {
        func note(_ why: OpeningReview.Waiting) -> String? {
            OpeningReview.coverage(total: 80, swept: 31, over: false, waiting: why) {
                $0 < 5 ? .evaluated : nil
            }.note
        }
        XCTAssertEqual(note(.paused), "Evaluations paused for a minute.")
        XCTAssertEqual(note(.offline), "You're offline, so there are no evaluations.")
        XCTAssertEqual(note(.failed), "Couldn't look up every move. Step to one to try again.")
    }

    func testTheSweepsOwnLimitIsNotAGap() {
        let c = coverage(31, [], total: 80)
        XCTAssertEqual(
            c.note, "Looked up to move 15 first, the rest as you go.")
        XCTAssertTrue(c.settled)
    }

    func testNoEvaluationAtAllIsNeverSettled() {
        let c = coverage(0, [0, 1, 2], total: 80)
        XCTAssertEqual(c.note, "Lichess has no evaluations for this game.")
        XCTAssertFalse(c.settled)
        XCTAssertEqual(coverage(0, [], total: 80), .init(note: looking, settled: false))
    }

    // Mate or stalemate on the board: the final position has nothing to evaluate.
    func testAFinishedGameNeedsNoFinalEvaluation() {
        XCTAssertEqual(
            coverage(7, [7], total: 7, over: true), .init(note: nil, settled: true))
        XCTAssertEqual(coverage(7, [7], total: 7).note, "Lichess has no evaluations after move 3.")
    }

    private func clean(
        _ verdicts: [MoveVerdict?], _ side: Side = .white, known: Int = 20, none: [Int] = [],
        listed: Bool = false
    ) -> String? {
        OpeningReview.cleanNote(
            verdicts: verdicts, side: side, answer: answers(known, none), listed: { _ in listed })
    }

    func testCleanStopsAtTheFirstUnjudgedMove() {
        XCTAssertEqual(
            clean([.book, .book, .best, nil, .good, .good]), "No mistakes found up to move 3.")
        // Move 2 was never judged, so the good move 3 after it doesn't count.
        XCTAssertEqual(clean([.book, .book, nil, .best, .good]), "No mistakes found up to move 1.")
        XCTAssertNil(clean([nil, .book, .best]))
        XCTAssertNil(clean([]))
    }

    func testCleanSaysWhenAMoveLeftWhatLichessKnows() {
        let v: [MoveVerdict?] = [.book, .book, nil, nil]
        XCTAssertEqual(
            clean(v, known: 3, none: [3]),
            "No mistakes found up to move 1. Move 2 isn't among Lichess's top moves, and it has no evaluation."
        )
        XCTAssertEqual(
            clean(v, known: 3, none: [3], listed: true), "No mistakes found up to move 1.")
        XCTAssertEqual(clean(v, known: 3), "No mistakes found up to move 1.")  // not answered yet
    }

    func testOnlyTheLearnersSlipsCount() {
        let v: [MoveVerdict?] = [.book, .blunder, .best, .good]
        XCTAssertEqual(clean(v, .white), "No mistakes found up to move 2.")
        XCTAssertNil(clean(v, .black))
        XCTAssertNil(clean([.inaccuracy, .good, .good]))
    }
}
