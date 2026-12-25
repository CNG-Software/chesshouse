// How reading a player's games is going, and the background work on them: the part of "Your games"
// (Screens/YourGamesModel.swift) that decides which late answer still counts. Two things run side
// by side when the screen opens, the games saved on the phone and a run that asks Chess.com, and
// either may finish first. Pure Foundation, Linux-safe, so it is unit tested.
import Foundation

// The load, in one quiet status line (the web's Status).
enum GamesStatus: Equatable {
    case loading(games: Int, oldest: String?)
    case done(games: Int, marked: Marked)
    case error(message: String, games: Int, oldest: String?)
    case empty
}

// What adding the holes changed in Review: spots that are new, and spots already there that got
// another miss.
struct Marked: Equatable {
    var added = 0
    var again = 0
}

struct GamesLoad: Equatable {
    // Whose games these are (lowercased).
    private(set) var player: String?
    // The run in flight: an answer from an older one is dropped.
    private(set) var run = 0
    // This launch has read the whole history of this player. A later refresh doesn't undo it.
    private(set) var finished = false
    private(set) var status = GamesStatus.loading(games: 0, oldest: nil)

    var failed: Bool {
        if case .error = status { return true }
        return false
    }

    // No more games are on their way: they are all here, or the load gave up.
    var settled: Bool { finished || failed }

    // Shows `username`'s games from now on; false when they already are.
    mutating func link(_ username: String) -> Bool {
        let name = username.lowercased()
        guard player != name else { return false }
        forget()
        player = name
        return true
    }

    mutating func forget() {
        self = GamesLoad(run: run + 1)
    }

    // A new run, over the `games` already on screen. Its number goes with everything it reports.
    mutating func begin(games: Int, oldest: String?) -> Int {
        run += 1
        status = .loading(games: games, oldest: oldest)
        return run
    }

    // The screens went away: whatever the run still reports is dropped.
    mutating func stop() {
        run += 1
    }

    // Whether the games saved on the phone still belong on screen when they have been read. That
    // has nothing to do with the run: one always starts right after the read does, and may already
    // have failed (offline). Only games that arrived first win.
    func takesSaved(of username: String, shown: Int) -> Bool {
        player == username.lowercased() && !finished && shown == 0
    }

    // The saved games are on screen. An error stays, and says how many games there are.
    mutating func saved(games: Int, oldest: String?) {
        if case .error(let message, _, _) = status {
            status = .error(message: message, games: games, oldest: oldest)
        } else {
            status = .loading(games: games, oldest: oldest)
        }
    }

    mutating func progress(games: Int, oldest: String?) {
        status = .loading(games: games, oldest: oldest)
    }

    mutating func fail(_ message: String, games: Int, oldest: String?) {
        status = .error(message: message, games: games, oldest: oldest)
    }

    mutating func finish(games: Int, marked: Marked) {
        finished = true
        status = games == 0 ? .empty : .done(games: games, marked: marked)
    }

    private init(run: Int) { self.run = run }
    init() {}
}

// One background job at a time. `start` does nothing while the job runs; after `cancel` a new one
// can start at once, and the old one's end never frees the new one's place. It isn't tied to a
// run, so a refresh neither stops the job nor blocks it.
@MainActor final class SingleWorker {
    private var task: Task<Void, Never>?
    private var turn = 0

    var running: Bool { task != nil }

    // `live` says whether the job may still publish: ask it after every await.
    func start(_ work: @escaping @MainActor (_ live: @MainActor () -> Bool) async -> Void) {
        guard task == nil else { return }
        turn += 1
        let mine = turn
        task = Task {
            await work { self.turn == mine && !Task.isCancelled }
            if self.turn == mine { self.task = nil }
        }
    }

    func cancel() {
        task?.cancel()
        task = nil
        turn += 1
    }
}
