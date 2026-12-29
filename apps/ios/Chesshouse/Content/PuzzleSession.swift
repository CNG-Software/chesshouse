// One try at a puzzle, as plain state: which move is next, wrong tries, the hint, and whether it
// was solved cleanly. The screen (Screens/PuzzleView.swift) plays the sounds and waits between
// moves, and records the result (ProgressStore.recordPuzzle): a miss as soon as `clean` goes
// false, a clean solve when `done`.
//
// It never judges a move: the board offers only the step's `legal` moves, and a move is right
// when it is the step's own `uci` or, on the last step, one of its `mates` (every checkmate there
// is accepted, as on Lichess). All of it comes from the content build, the position after another
// checkmate included (`otherMates`). Pure Foundation.
import Foundation

struct PuzzleSession: Equatable, Sendable {
    // After this many wrong tries at one move, the answer is shown.
    static let triesBeforeAnswer = 2

    enum Outcome: Equatable, Sendable {
        case right
        case wrong(shown: Bool)  // shown: this try brought up the answer
        case ignored  // not the learner's turn, or not a legal move
    }

    let puzzle: Puzzle
    private(set) var played = 0  // steps on the board
    private(set) var tries = 0  // wrong tries at the current move
    private(set) var hint = false  // the answer to the current move is showing
    private(set) var clean = true  // no wrong move and no shown answer so far
    // The checkmate the learner found instead of the listed one, once played.
    private(set) var otherMate: PlayedMate?
    struct PlayedMate: Equatable, Sendable {
        let uci: String
        let move: OtherMate
    }

    init(_ puzzle: Puzzle) { self.puzzle = puzzle }

    // The learner plays the opening's side; the first step is always the opponent's.
    var side: Side { puzzle.steps.first?.color == .white ? .black : .white }
    var done: Bool { played >= puzzle.steps.count }
    var expected: PuzzleStep? { done ? nil : puzzle.steps[played] }
    var myTurn: Bool { expected?.color == side }
    var last: PuzzleStep? { played > 0 ? puzzle.steps[played - 1] : nil }
    // The learner has already found a move of this solution.
    var underWay: Bool { played > 1 }

    var fen: String {
        guard let last else { return puzzle.steps.first?.fenBefore ?? "8/8/8/8/8/8/8/8 w - - 0 1" }
        return otherMate?.move.fenAfter ?? last.fenAfter
    }
    var lastMove: String? { otherMate?.uci ?? last?.uci }

    // Plays the opponent's next move and returns it, or nil when it isn't their turn.
    mutating func reply() -> PuzzleStep? {
        guard let step = expected, step.color != side else { return nil }
        played += 1
        return step
    }

    mutating func play(_ uci: String) -> Outcome {
        guard myTurn, let step = expected, step.legal?.contains(uci) == true else {
            return .ignored
        }
        let lastStep = played == puzzle.steps.count - 1
        if uci == step.uci || (lastStep && step.mates?.contains(uci) == true) {
            if uci != step.uci {
                otherMate = step.otherMates?[uci].map { PlayedMate(uci: uci, move: $0) }
            }
            played += 1
            tries = 0
            hint = false
            return .right
        }
        clean = false
        tries += 1
        let shown = tries >= Self.triesBeforeAnswer && !hint
        if shown { hint = true }
        return .wrong(shown: shown)
    }

    // "Show me": shows the current move's answer. False when there's nothing to show.
    mutating func show() -> Bool {
        guard myTurn, !hint else { return false }
        hint = true
        clean = false
        return true
    }

    // MARK: - The solution

    struct NumberedMove: Equatable, Sendable {
        let number: String  // "12. " or "12...", or "" when the move before it was White's
        let san: String
        let mine: Bool
    }

    // The solution from the learner's first move, numbered as in the game it comes from. The
    // moves are the puzzle's own, also when the learner mated another way.
    var solution: [NumberedMove] {
        puzzle.steps.enumerated().dropFirst().map { i, step in
            let white = step.color == .white
            let n = Self.moveNumber(step.fenBefore)
            return NumberedMove(
                number: white ? "\(n). " : i == 1 ? "\(n)..." : "", san: step.san,
                mine: step.color == side)
        }
    }

    // For VoiceOver: "12. Nxe5 dxe5 13. Qh5#".
    var spokenSolution: String {
        solution.map { $0.number + $0.san }.joined(separator: " ")
    }

    // "12." or "12..." before one step's move on its own.
    func number(_ step: PuzzleStep) -> String {
        "\(Self.moveNumber(step.fenBefore)).\(step.color == .black ? ".." : "")"
    }

    // A FEN's last field: the number of the move about to be played.
    private static func moveNumber(_ fen: String) -> Int {
        fen.split(separator: " ").last.flatMap { Int($0) } ?? 1
    }
}
