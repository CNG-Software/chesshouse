// No scroll indicators anywhere, like the website on touch screens: a scroll view with an
// indicator shows up in the accessibility tree as "Vertical scroll bar, N pages".
import XCTest

final class ScrollIndicatorUITests: XCTestCase {
    private var app: XCUIApplication!

    override func setUp() {
        continueAfterFailure = false
        app = XCUIApplication()
    }

    func testNoScrollIndicatorWhileScrolling() {
        app.launchArguments = ["-uitestSkipWelcome"]
        app.launch()

        let italian = element("opening-italian-game")
        XCTAssertTrue(italian.waitForExistence(timeout: 20), "no Italian Game row")
        assertNoIndicator(on: "the Openings list")

        italian.tap()
        // The line rows sit lower in a lazy list: scroll to Learn, checking as we go.
        let learn = element("learn-giuoco-pianissimo")
        var swipes = 0
        while !(learn.exists && learn.isHittable) && swipes < 12 {
            app.swipeUp(velocity: .slow)
            assertNoBars(on: "an opening page")
            swipes += 1
        }
        XCTAssertTrue(learn.isHittable, "couldn't scroll to Learn")
        learn.tap()
        XCTAssertTrue(app.buttons["Next move"].waitForExistence(timeout: 10))
        assertNoIndicator(on: "Learn")

        app.navigationBars.buttons.element(boundBy: 0).tap()
        app.navigationBars.buttons.element(boundBy: 0).tap()
        app.buttons["settings-button"].firstMatch.tap()
        XCTAssertTrue(app.buttons["System"].waitForExistence(timeout: 10))
        assertNoIndicator(on: "Settings")
        app.buttons["settings-done"].tap()
    }

    // Scroll, then look while the indicator would still be showing.
    private func assertNoIndicator(
        on screen: String, file: StaticString = #filePath, line: UInt = #line
    ) {
        app.swipeUp(velocity: .slow)
        assertNoBars(on: screen, file: file, line: line)
        app.swipeDown(velocity: .fast)
    }

    private func assertNoBars(
        on screen: String, file: StaticString = #filePath, line: UInt = #line
    ) {
        let bars = app.descendants(matching: .any).matching(
            NSPredicate(format: "label BEGINSWITH 'Vertical scroll bar'"))
        XCTAssertEqual(
            bars.count, 0, "a scroll indicator shows on \(screen)", file: file, line: line)
    }

    private func element(_ id: String) -> XCUIElement {
        app.descendants(matching: .any)[id].firstMatch
    }
}
