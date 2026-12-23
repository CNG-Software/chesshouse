// The core loop end to end: open the Italian Game, learn its first line to the end, drill it
// with correct taps for a perfect result, see the line marked as drilled, then travel 30 days
// ahead (the DEBUG clock) and find the line due in Review.
import XCTest

final class CoreFlowUITests: XCTestCase {
    private var app: XCUIApplication!

    // The Italian Game's first main line (Giuoco Pianissimo): White's moves as UCI, read from
    // packages/openings/generated/app/openings.json. If the lesson changes, update these.
    private let lineId = "giuoco-pianissimo"
    private let learnerMoves = [
        "e2e4", "g1f3", "f1c4", "c2c3", "d2d3", "e1g1", "f1e1", "c4b3", "h2h3", "b1d2",
    ]

    override func setUp() {
        continueAfterFailure = false
        app = XCUIApplication()
    }

    func testLearnDrillReview() {
        app.launchArguments = ["-uitestResetProgress", "-uitestSkipWelcome"]
        app.launch()

        // Openings → Italian Game.
        let italian = element("opening-italian-game")
        XCTAssertTrue(italian.waitForExistence(timeout: 20), "no Italian Game row")
        italian.tap()

        // Learn the first line to the end.
        let learn = element("learn-\(lineId)")
        scrollTo(learn)
        XCTAssertEqual(learn.label, "Learn this line")
        learn.tap()
        let next = app.buttons["Next move"]
        XCTAssertTrue(next.waitForExistence(timeout: 10))
        var taps = 0
        while next.isEnabled && taps < 40 {
            next.tap()
            taps += 1
        }
        XCTAssertEqual(taps, 19, "the line should take 19 steps")
        XCTAssertTrue(app.staticTexts["Plans from here"].waitForExistence(timeout: 5))
        goBack()

        // Learned, so the drill is now the prominent action; play every move correctly.
        let drill = element("drill-\(lineId)")
        scrollTo(drill)
        drill.tap()
        let prompt = element("drill-prompt")
        for uci in learnerMoves {
            let from = String(uci.prefix(2))
            let to = String(uci.dropFirst(2).prefix(2))
            wait(prompt, label: "Your move", timeout: 10)
            square(from).tap()
            // The selection shows its targets; wait for it so the second tap lands on a
            // selected piece.
            let hinted = NSPredicate(format: "value == %@", "legal move")
            XCTAssertEqual(
                XCTWaiter.wait(
                    for: [expectation(for: hinted, evaluatedWith: square(to))], timeout: 5),
                .completed, "\(from) wasn't selected")
            square(to).tap()
            // The piece lands on its square before the opponent replies.
            let landed = NSPredicate(format: "NOT (label ENDSWITH %@)", "empty")
            XCTAssertEqual(
                XCTWaiter.wait(
                    for: [expectation(for: landed, evaluatedWith: square(to))], timeout: 5),
                .completed, "\(uci) wasn't played")
        }
        let title = element("drill-result-title")
        XCTAssertTrue(title.waitForExistence(timeout: 10), "no drill result")
        XCTAssertEqual(title.label, "Perfect")

        // Back on the opening, the line is drilled and scheduled ("Learning, back in 10 min"
        // after a first clean drill, per FSRS's learning steps), no longer new.
        let back = app.buttons["Back to the Italian Game"]
        scrollTo(back)
        back.tap()
        let status = element("status-\(lineId)")
        scrollTo(status)
        XCTAssertTrue(
            status.label.hasPrefix("Learning, back in") || status.label.hasPrefix("Review in"),
            "status is \(status.label)")

        // A month later the line is due: Review lists it.
        app.terminate()
        app.launchArguments = ["-uitestClockOffsetDays", "30", "-uitestSkipWelcome"]
        app.launch()
        let reviewTab = app.tabBars.buttons["Review"]
        XCTAssertTrue(reviewTab.waitForExistence(timeout: 20))
        reviewTab.tap()
        XCTAssertTrue(
            element("due-italian-game/\(lineId)").waitForExistence(timeout: 10),
            "the drilled line isn't due in Review after 30 days")
        XCTAssertTrue(element("review-start").exists)
    }

    // MARK: - Helpers

    private func element(_ id: String) -> XCUIElement {
        app.descendants(matching: .any)[id].firstMatch
    }

    private func square(_ name: String) -> XCUIElement { element("square-\(name)") }

    private func wait(_ e: XCUIElement, label: String, timeout: TimeInterval) {
        let p = NSPredicate(format: "label == %@", label)
        XCTAssertEqual(
            XCTWaiter.wait(for: [expectation(for: p, evaluatedWith: e)], timeout: timeout),
            .completed, "\(e) label is \(e.label), expected \(label)")
    }

    private func scrollTo(_ e: XCUIElement, file: StaticString = #filePath, line: UInt = #line) {
        var swipes = 0
        while !(e.exists && e.isHittable) && swipes < 12 {
            app.swipeUp(velocity: .slow)
            swipes += 1
        }
        XCTAssertTrue(e.isHittable, "couldn't scroll to \(e)", file: file, line: line)
    }

    private func goBack() {
        app.navigationBars.buttons.element(boundBy: 0).tap()
    }
}
