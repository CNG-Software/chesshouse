import XCTest
@testable import ChesshouseCore

final class SmokeTests: XCTestCase {
    func testISODateRoundTrip() {
        let s = "2026-01-01T09:10:00.000Z"
        XCTAssertEqual(ISODate.string(ISODate.parse(s)!), s)
    }
}
