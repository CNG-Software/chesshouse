// GamesLoad and SingleWorker: the saved games show whatever the run that asks Chess.com does, and
// the background work on the games can always start again.
import XCTest

@testable import ChesshouseCore

final class GamesLoadTests: XCTestCase {
    // The order the screen does it in: link, start reading the saved games, begin the run.
    private func opened() -> (GamesLoad, Int) {
        var s = GamesLoad()
        XCTAssertTrue(s.link("Learner"))
        XCTAssertFalse(s.link("learner"))
        let id = s.begin(games: 0, oldest: nil)
        return (s, id)
    }

    func testSavedGamesShowWhileTheRunLoads() {
        var (s, id) = opened()
        XCTAssertTrue(s.takesSaved(of: "Learner", shown: 0))
        s.saved(games: 40, oldest: "2026-03")
        XCTAssertEqual(s.status, .loading(games: 40, oldest: "2026-03"))
        XCTAssertEqual(s.run, id)  // the run still reports
        XCTAssertFalse(s.settled)
    }

    func testSavedGamesShowAfterTheRunFailed() {
        var (s, _) = opened()
        s.fail("You're offline.", games: 0, oldest: nil)
        XCTAssertTrue(s.takesSaved(of: "learner", shown: 0))
        s.saved(games: 40, oldest: "2026-03")
        XCTAssertEqual(
            s.status, .error(message: "You're offline.", games: 40, oldest: "2026-03"))
        // Nothing more is coming, so best and worst may come from these.
        XCTAssertTrue(s.settled)
        XCTAssertFalse(s.finished)
    }

    func testSavedGamesNeverReplaceNewerOnes() {
        var (s, _) = opened()
        XCTAssertFalse(s.takesSaved(of: "learner", shown: 12))
        s.finish(games: 0, marked: Marked())
        XCTAssertEqual(s.status, .empty)
        XCTAssertFalse(s.takesSaved(of: "learner", shown: 0))
        XCTAssertTrue(s.link("someone-else"))
        XCTAssertFalse(s.takesSaved(of: "learner", shown: 0))
        s.forget()
        XCTAssertFalse(s.takesSaved(of: "someone-else", shown: 0))
    }

    func testARefreshKeepsWhatIsKnown() {
        var (s, id) = opened()
        s.finish(games: 40, marked: Marked(added: 1))
        let next = s.begin(games: 40, oldest: "2026-03")
        XCTAssertNotEqual(next, id)
        XCTAssertEqual(s.status, .loading(games: 40, oldest: "2026-03"))
        XCTAssertTrue(s.settled)  // best and worst stay
        let before = s.run
        s.forget()
        XCTAssertNotEqual(s.run, before)  // an old run's answer is dropped
        XCTAssertFalse(s.finished)
        XCTAssertNil(s.player)
    }

    // Waits for the main actor's queue to settle, up to a second.
    @MainActor private func until(_ done: () -> Bool) async {
        for _ in 0..<1000 where !done() { try? await Task.sleep(for: .milliseconds(1)) }
        XCTAssertTrue(done())
    }

    @MainActor func testAWorkerStartsAgainAfterItEnds() async {
        let worker = SingleWorker()
        var ran = 0
        worker.start { _ in ran += 1 }
        worker.start { _ in ran += 10 }  // one at a time
        await until { !worker.running }
        XCTAssertEqual(ran, 1)
        worker.start { _ in ran += 1 }
        await until { !worker.running }
        XCTAssertEqual(ran, 2)
    }

    @MainActor func testACancelledWorkerNeitherPublishesNorBlocksTheNext() async {
        let worker = SingleWorker()
        var gate: CheckedContinuation<Void, Never>?
        var published: [String] = []
        var oldEnded = false
        worker.start { live in
            await withCheckedContinuation { gate = $0 }
            if live() { published.append("old") }
            oldEnded = true
        }
        await until { gate != nil }
        worker.cancel()
        XCTAssertFalse(worker.running)

        var second: CheckedContinuation<Void, Never>?
        worker.start { live in
            await withCheckedContinuation { second = $0 }
            if live() { published.append("new") }
        }
        await until { second != nil }
        gate?.resume()
        await until { oldEnded }
        try? await Task.sleep(for: .milliseconds(5))
        XCTAssertTrue(worker.running)  // the old one's end didn't free the new one's place
        second?.resume()
        await until { !worker.running }
        XCTAssertEqual(published, ["new"])
    }
}
