// The game viewer's Lichess cloud evaluations (Games/CloudEvalClient.swift), asked for politely
// (the web's components/games/use-evals.ts): the opening's positions (`sweep`) one after another
// when the viewer opens, stopping after 3 positions in a row with no evaluation (or 3 failed
// requests), and the positions the learner is looking at (`want`) once they've stayed on screen
// for 0.3s (the screen debounces). The client serialises every request; a request already sent
// finishes and is cached even if the screen moved on, and the stale caller ignores it. A 429
// pause waits until it ends and then carries on; offline stops asking until the next step.
// Only a 404 means "no evaluation": a failure (network, server, too slow, nothing playable) isn't
// stored, isn't a sweep miss, and is asked again when the position is next on screen.
//
// Lichess's raw lines are turned into standard UCI and SAN here, off the main actor, through
// GameReplay.line from the game's kept positions (no replay); a line that won't play is dropped.
import Observation
import SwiftUI

@MainActor @Observable final class GameEvals {
    // (`noEval`, not `none`: a `none` case is easily read as an Optional's nil.)
    enum Status: Equatable { case ready, noEval, loading, paused, offline, failed }

    // A position's evaluation, with each line's SAN (as many moves as the line has, up to 12).
    struct Shown: Equatable, Sendable {
        let eval: CloudEval
        let sans: [[String]]
    }

    static let sweepPlies = 30
    static let sweepMisses = OpeningReview.misses

    static let sweepFailures = 3

    let positions: GamePositions  // the replayed game, for its evaluation lines
    let fens: [String]  // fens[p]: the position after p plies (fens[0] is the start)
    let epds: [String]

    private(set) var results: [Int: Shown] = [:]  // by position index
    private(set) var missing: Set<Int> = []
    private(set) var failed: Set<Int> = []
    private(set) var offline = false
    private(set) var pausedUntil: Date?
    private var sweeps = 0  // sweeps in flight (a cancelled one may still be ending)

    // What the opening's look-ups are waiting for, until they are done.
    var waiting: OpeningReview.Waiting {
        if offline { return .offline }
        if pausedUntil != nil { return .paused }
        return sweeps == 0 && !failed.isEmpty ? .failed : .loading
    }

    // What Lichess said about a position: an evaluation, or that it has none; nil while that
    // isn't known (loading, paused, offline, failed).
    func answer(_ p: Int) -> OpeningReview.Answer? {
        results[p] != nil ? .evaluated : missing.contains(p) ? OpeningReview.Answer.none : nil
    }

    init(plies: [ReplayPly], positions: GamePositions) {
        self.positions = positions
        fens = [GameReplay.startFen] + plies.map(\.fen)
        epds = fens.map { $0.split(separator: " ").prefix(4).joined(separator: " ") }
    }

    // Whether requests may go out (no pause running, not known to be offline).
    var active: Bool { pausedUntil == nil && !offline }

    func get(_ p: Int) -> CloudEval? { results[p]?.eval }

    func shown(_ p: Int) -> Shown? { results[p] }

    func status(_ p: Int) -> Status {
        if results[p] != nil { return .ready }
        if missing.contains(p) { return .noEval }
        if offline { return .offline }
        if pausedUntil != nil { return .paused }
        if failed.contains(p) { return .failed }
        return .loading
    }

    // The opening, in order: the start and the first 30 plies, until 3 misses in a row.
    func sweep() async {
        sweeps += 1
        defer { sweeps -= 1 }
        var misses = 0
        var failures = 0
        for p in 0...min(Self.sweepPlies, fens.count - 1) {
            guard active, !Task.isCancelled else { return }
            if results[p] == nil && !missing.contains(p) {
                guard let answer = await ask(p) else { return }
                if answer == .failed {
                    // Not a miss: Lichess may well have it. Asked again when it's on screen.
                    failures += 1
                    if failures >= Self.sweepFailures { return }
                    continue
                }
                if answer != .ready && answer != .noEval { return }
            }
            misses = results[p] != nil ? 0 : misses + 1
            if misses >= Self.sweepMisses { return }
        }
    }

    // The positions on screen (the one on the board, then the one before it).
    func want(_ positions: [Int]) async {
        offline = false  // a step tries again
        for p in positions where fens.indices.contains(p) {
            guard active, !Task.isCancelled else { return }
            if results[p] != nil || missing.contains(p) { continue }
            guard let answer = await ask(p), answer != .paused else { return }
        }
    }

    // After the pause: everything may ask again.
    func resume() {
        pausedUntil = nil
    }

    // One position. nil when the task was cancelled (nothing is recorded then).
    private func ask(_ p: Int) async -> Status? {
        let epd = epds[p]
        let answer = await CloudEvalClient.shared.evaluation(fen: fens[p], epd: epd)
        if Task.isCancelled { return nil }
        switch answer {
        case .found(let raw):
            let positions = self.positions
            let shown = await Task.detached(priority: .userInitiated) {
                Self.normalise(raw, positions, at: p)
            }.value
            if Task.isCancelled { return nil }
            guard let shown else {
                // A 200 with nothing playable: a failure, asked again later.
                failed.insert(p)
                return .failed
            }
            failed.remove(p)
            results[p] = shown
            return .ready
        case .missing:
            failed.remove(p)
            missing.insert(p)
            return .noEval
        case .paused:
            pausedUntil =
                await CloudEvalClient.shared.pausedUntil
                ?? Date().addingTimeInterval(CloudEvalClient.pause)
            return .paused
        case .offline:
            offline = true
            return .offline
        case .failed:
            failed.insert(p)
            return .failed
        }
    }

    // Lichess's lines from position `p` in standard UCI, with SAN; nil when none will play.
    nonisolated private static func normalise(_ raw: RawEval, _ positions: GamePositions, at p: Int)
        -> Shown?
    {
        var lines: [EvalLine] = []
        var lineSans: [[String]] = []
        for l in raw.lines {
            guard l.cp != nil || l.mate != nil,
                let played = GameReplay.line(from: positions, at: p, ucis: l.moves),
                !played.ucis.isEmpty
            else { continue }
            lines.append(EvalLine(ucis: played.ucis, cp: l.cp, mate: l.mate))
            lineSans.append(played.sans)
        }
        guard !lines.isEmpty else { return nil }
        return Shown(eval: CloudEval(depth: raw.depth, lines: lines), sans: lineSans)
    }
}
