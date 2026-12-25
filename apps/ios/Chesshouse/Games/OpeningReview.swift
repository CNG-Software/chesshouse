// What the game viewer may say about the learner's mistakes, and about how far Lichess's
// evaluations reach. The cloud covers only about the first 8-10 moves of an ordinary game, so the
// screen says where it stopped, and never that the rest was clean. Everything is read from answers
// Lichess has given (an evaluation, or a 404), so nothing is claimed while a position is still
// loading, paused, offline or failed. The rules and words are the web's
// (components/games/judgements.ts). Pure Foundation, Linux-safe, no chess rules.
//
// Positions are numbered by plies played (0 the start, `total` the final one). A slip is the
// 0-based index of a learner's inaccuracy, mistake or blunder, which is also the number of the
// position BEFORE it: where "Previous mistake" and "Next mistake" go.
import Foundation

extension MoveVerdict {
    // The verdicts the mistake buttons stop at and the graph marks.
    var isSlip: Bool { self == .inaccuracy || self == .mistake || self == .blunder }
}

enum OpeningReview {
    // This many positions in a row without an evaluation mean Lichess has run out
    // (GameEvals.sweep stops there too).
    static let misses = 3

    // What Lichess answered about a position; nil (no Answer) while that isn't known.
    enum Answer { case evaluated, none }

    // MARK: - The mistake buttons

    // "Next mistake" starts with this very position until it has been asked about (`asked`): the
    // viewer may open on one.
    static func next(_ slips: [Int], from position: Int, asked: Bool) -> Int? {
        slips.first { $0 > position || ($0 == position && !asked) }
    }

    static func previous(_ slips: [Int], from position: Int) -> Int? {
        slips.last { $0 < position }
    }

    // MARK: - How far the evaluations reach

    struct Coverage: Equatable {
        let note: String?
        let settled: Bool  // the opening has been looked up, so it can be summed up
    }

    // What the opening's look-ups are waiting for, until they are done.
    enum Waiting {
        case loading, paused, offline, failed

        var note: String {
            switch self {
            case .loading: "Looking up evaluations…"
            case .paused: "Evaluations paused for a minute."
            case .offline: "You're offline, so there are no evaluations."
            case .failed: "Couldn't look up every move. Step to one to try again."
            }
        }
    }

    // `swept`: how many positions are looked up when the viewer opens. `over`: the game ended on
    // the board (mate or stalemate), so its last position has nothing to evaluate. Until the
    // opening's look-ups are done, the note only says what they are waiting for.
    static func coverage(
        total: Int, swept: Int, over: Bool, waiting: Waiting, answer: (Int) -> Answer?
    ) -> Coverage {
        guard sweepIsOver(total: total, swept: swept, answer: answer) else {
            return Coverage(note: waiting.note, settled: false)
        }
        let last = (0...total).last { answer($0) == .evaluated } ?? -1
        let next = (last + 1)..<min(last + 1 + misses, total + 1)
        let ended = !next.isEmpty && next.allSatisfy { answer($0) == Answer.none }
        var note: String? = nil
        if ended && !(over && last == total - 1) {
            note =
                last > 0
                ? "Lichess has no evaluations after move \((last + 1) / 2)."
                : "Lichess has no evaluations for this game."
        } else if !ended && total >= swept && (0..<swept).allSatisfy({ answer($0) != nil }) {
            note = "Looked up to move \((swept - 1) / 2) first, the rest as you go."
        }
        return Coverage(note: note, settled: last > 0)
    }

    // Whether every position the sweep asks about has its answer, in its order: up to its end, or
    // to the misses in a row it stops at. An evaluation further on (the learner looked there)
    // doesn't fill a gap before it.
    private static func sweepIsOver(total: Int, swept: Int, answer: (Int) -> Answer?) -> Bool {
        var inARow = 0
        for p in 0..<min(swept, total + 1) {
            guard let a = answer(p) else { return false }
            inARow = a == .none ? inARow + 1 : 0
            if inARow == misses { return true }
        }
        return true
    }

    // "No mistakes found up to move 9.": how far the learner's moves have all been judged without
    // a slip, or nil when there is a slip or their first move has no verdict. It stops at their
    // first unjudged move, because a bad move often leads to a position Lichess has never
    // evaluated; when that is what happened (Lichess knows the position before it, doesn't list
    // the move, and has nothing on the position after it), it says so. Only for a settled
    // coverage.
    static func cleanNote(
        verdicts: [MoveVerdict?], side: Side, answer: (Int) -> Answer?, listed: (Int) -> Bool
    ) -> String? {
        let mine = verdicts.indices.filter { ($0 % 2 == 0) == (side == .white) }
        if mine.contains(where: { verdicts[$0]?.isSlip == true }) { return nil }
        let gap = mine.firstIndex { verdicts[$0] == nil }
        guard let judged = mine[..<(gap ?? mine.endIndex)].last else { return nil }
        let note = "No mistakes found up to move \(judged / 2 + 1)."
        guard let gap else { return note }
        let open = mine[gap]
        guard answer(open) == .evaluated, !listed(open), answer(open + 1) == Answer.none else {
            return note
        }
        return
            "\(note) Move \(open / 2 + 1) isn't among Lichess's top moves, and it has no evaluation."
    }
}
