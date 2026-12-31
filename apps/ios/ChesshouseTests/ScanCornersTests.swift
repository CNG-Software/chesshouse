// The corner handles against apps/web/lib/corners.ts (the "corners" cases of
// fixtures/analysis-vectors.json), and the camera's square in the photo.
import XCTest

@testable import ChesshouseCore

final class ScanCornersTests: XCTestCase {
    private struct Corners: Decodable {
        let name: String
        let points: [[Double]]
        // Which handle is which corner...
        let order: [Int]?
        let shaped: Bool?
        // ... or all of them moved, on a picture of this size.
        let by: [Double]?
        let width: Int?
        let height: Int?
        let inside: [[Double]]?
        let together: [[Double]]?
    }

    private func compare(_ got: [ScanPoint], _ want: [[Double]], _ name: String) {
        XCTAssertEqual(got.count, want.count, name)
        for (g, w) in zip(got, want) {
            XCTAssertEqual(g.x, w[0], accuracy: 1e-9, name)
            XCTAssertEqual(g.y, w[1], accuracy: 1e-9, name)
        }
    }

    func testCorners() throws {
        var (ordered, moved) = (0, 0)
        for c in try AnalysisVectors.cases("corners", as: Corners.self) {
            let points = c.points.map { ScanPoint(x: $0[0], y: $0[1]) }
            if let order = c.order {
                XCTAssertEqual(ScanCorners.clockwise(points), order, c.name)
                XCTAssertEqual(ScanCorners.ordered(points), order.map { points[$0] }, c.name)
                XCTAssertEqual(ScanCorners.boardShaped(points), c.shaped, c.name)
                ordered += 1
            } else {
                let by = try XCTUnwrap(c.by, c.name)
                let width = try XCTUnwrap(c.width, c.name)
                let height = try XCTUnwrap(c.height, c.name)
                compare(
                    ScanCorners.keptInside(points, width: width, height: height),
                    try XCTUnwrap(c.inside, c.name), "\(c.name), kept inside")
                compare(
                    ScanCorners.movedTogether(
                        points, by: ScanPoint(x: by[0], y: by[1]), width: width, height: height),
                    try XCTUnwrap(c.together, c.name), "\(c.name), moved together")
                moved += 1
            }
        }
        XCTAssertGreaterThan(ordered, 0)
        XCTAssertGreaterThan(moved, 0)
    }

    // The preview fills a 400x800 view with a 3000x4000 photo, at a fifth of its size, so the
    // photo's sides are cut off: a 300-point square is 1500 pixels, 1875 with the room around it.
    func testCameraGuide() {
        let guide = CameraGuide(view: CGSize(width: 400, height: 800), side: 300)
        XCTAssertEqual(
            guide.rect(in: 3000, 4000), PixelRect(x: 562, y: 1062, width: 1876, height: 1876))
        // Never past the photo, and all of it when there's nothing to go by.
        XCTAssertEqual(
            CameraGuide(view: CGSize(width: 400, height: 400), side: 400).rect(in: 900, 900),
            PixelRect(x: 0, y: 0, width: 900, height: 900))
        XCTAssertEqual(
            CameraGuide(view: .zero, side: 300).rect(in: 30, 40),
            PixelRect(x: 0, y: 0, width: 30, height: 40))
    }
}
