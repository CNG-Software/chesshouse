// The appearance switch: Dark and Light force a mode, and System must follow the phone again
// even after one of them was picked (preferredColorScheme(nil) alone leaves the old mode in
// place). A cold launch on System gives the phone's own mode to compare against.
import XCTest

final class AppearanceUITests: XCTestCase {
    private var app: XCUIApplication!

    override func setUp() {
        continueAfterFailure = false
        app = XCUIApplication()
    }

    func testSystemFollowsThePhoneAfterAForcedMode() {
        app.launchArguments = ["-uitestAppearance", "system", "-uitestSkipWelcome"]
        app.launch()

        let settings = app.buttons["settings-button"].firstMatch
        XCTAssertTrue(settings.waitForExistence(timeout: 20))
        settings.tap()
        XCTAssertTrue(app.buttons["System"].waitForExistence(timeout: 10))
        let phoneIsDark = isDark()

        for (choice, dark) in [
            ("Dark", true), ("System", phoneIsDark), ("Light", false), ("System", phoneIsDark),
            ("Dark", true), ("System", phoneIsDark),
        ] {
            app.buttons[choice].tap()
            XCTAssertEqual(isDark(), dark, "after \(choice), expected \(dark ? "Dark" : "Light")")
        }
    }

    // The screen background at the left edge, halfway down (the Settings sheet's margin), after
    // the switch has settled.
    private func isDark(file: StaticString = #filePath, line: UInt = #line) -> Bool {
        Thread.sleep(forTimeInterval: 0.8)
        guard let image = XCUIScreen.main.screenshot().image.cgImage,
            let data = image.dataProvider?.data, let bytes = CFDataGetBytePtr(data)
        else {
            XCTFail("no screenshot", file: file, line: line)
            return false
        }
        let x = image.width / 100
        let y = image.height / 2
        let i = y * image.bytesPerRow + x * (image.bitsPerPixel / 8)
        let luminance =
            (0.2126 * Double(bytes[i]) + 0.7152 * Double(bytes[i + 1])
                + 0.0722 * Double(bytes[i + 2])) / 255
        XCTAssertTrue(
            luminance < 0.3 || luminance > 0.8,
            "background is neither dark nor light: \(luminance)",
            file: file, line: line)
        return luminance < 0.5
    }
}
