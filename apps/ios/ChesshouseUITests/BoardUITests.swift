// The board, driven through the DEBUG harness (launch argument -boardHarness): tap and drag
// moves, an illegal move that must not move, and the promotion picker.
import XCTest

final class BoardUITests: XCTestCase {
    private var app: XCUIApplication!

    override func setUp() {
        continueAfterFailure = false
        app = XCUIApplication()
        app.launchArguments = ["-boardHarness"]
        app.launch()
        XCTAssertTrue(square("e2").waitForExistence(timeout: 15), "the harness board didn't appear")
    }

    private func square(_ name: String) -> XCUIElement {
        app.descendants(matching: .any)["square-\(name)"]
    }

    private var lastMove: XCUIElement { app.staticTexts["harness-last-move"] }

    private func waitForLastMove(_ uci: String) {
        let shown = NSPredicate(format: "label == %@", uci)
        let result = XCTWaiter.wait(
            for: [expectation(for: shown, evaluatedWith: lastMove)], timeout: 5)
        XCTAssertEqual(result, .completed, "last move is \(lastMove.label), expected \(uci)")
    }

    func testTapMove() {
        XCTAssertEqual(square("e2").label, "e2, white pawn")
        XCTAssertEqual(square("e4").label, "e4, empty")
        square("e2").tap()
        // The selected pawn's targets are announced as legal moves.
        let hinted = NSPredicate(format: "value == %@", "legal move")
        XCTAssertEqual(
            XCTWaiter.wait(
                for: [expectation(for: hinted, evaluatedWith: square("e4"))], timeout: 5),
            .completed, "e4 isn't announced as a legal move")
        square("e4").tap()
        waitForLastMove("e2e4")
        XCTAssertEqual(square("e4").label, "e4, white pawn")
        XCTAssertEqual(square("e2").label, "e2, empty")
    }

    func testIllegalMoveDoesNotMove() {
        square("e2").tap()
        square("e5").tap()
        XCTAssertEqual(lastMove.label, "none")
        XCTAssertEqual(square("e2").label, "e2, white pawn")
        XCTAssertEqual(square("e5").label, "e5, empty")
        // An illegal drag snaps back too.
        square("e2").press(forDuration: 0.1, thenDragTo: square("e5"))
        XCTAssertEqual(lastMove.label, "none")
        XCTAssertEqual(square("e2").label, "e2, white pawn")
    }

    func testDragMove() {
        square("g1").press(forDuration: 0.1, thenDragTo: square("f3"))
        waitForLastMove("g1f3")
        XCTAssertEqual(square("f3").label, "f3, white knight")
    }

    func testPromotionPicker() {
        app.buttons["Promotion"].tap()
        XCTAssertTrue(square("e7").waitForExistence(timeout: 5))
        XCTAssertEqual(square("e7").label, "e7, white pawn")
        square("e7").tap()
        square("e8").tap()
        let knight = app.buttons["promote-n"]
        XCTAssertTrue(knight.waitForExistence(timeout: 5), "no promotion picker")
        XCTAssertEqual(lastMove.label, "none")
        knight.tap()
        waitForLastMove("e7e8n")
        XCTAssertEqual(square("e8").label, "e8, white knight")
    }
}
