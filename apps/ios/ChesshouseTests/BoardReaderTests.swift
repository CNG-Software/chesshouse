// The diagram reader against packages/scan on every picture of fixtures/scan: what reads.json
// says the website's code finds there, with and without corners placed by hand, and the
// networks alone against the originals (network.json).
import XCTest

@testable import ChesshouseCore

final class BoardReaderTests: XCTestCase {
    private struct Read: Decodable {
        let found: Bool
        let placement: String
        let fromBlack: Bool
        let reliable: Bool
        let corners: [[Double]]
        let sure: [Double]
    }
    private struct Reads: Decodable {
        struct Found: Decodable {
            let name: String
            let read: Read
        }
        struct Placed: Decodable {
            struct Point: Decodable {
                let x: Double
                let y: Double
            }
            let name: String
            let given: [Point]
            let read: Read
        }
        let reads: [Found]
        let placed: [Placed]
    }
    private struct Network: Decodable {
        let board: String
        let probs: [Double]
    }

    // The furthest any answer was from the website's, printed so that a drift shows before it
    // breaks a tolerance.
    private var worst = (corner: 0.0, sure: 0.0)

    private func compare(_ got: BoardRead, _ want: Read, _ name: String) {
        XCTAssertEqual(got.found, want.found, name)
        XCTAssertEqual(got.placement, want.placement, name)
        XCTAssertEqual(got.fromBlack, want.fromBlack, name)
        XCTAssertEqual(got.reliable, want.reliable, name)
        XCTAssertEqual(got.corners.count, 4, name)
        XCTAssertEqual(want.corners.count, 4, name)
        for (i, (g, w)) in zip(got.corners, want.corners).enumerated() {
            XCTAssertEqual(g.x, w[0], accuracy: 0.5, "\(name), corner \(i)")
            XCTAssertEqual(g.y, w[1], accuracy: 0.5, "\(name), corner \(i)")
            worst.corner = max(worst.corner, abs(g.x - w[0]), abs(g.y - w[1]))
        }
        XCTAssertEqual(got.sure.count, 64, name)
        XCTAssertEqual(want.sure.count, 64, name)
        for (s, (g, w)) in zip(got.sure, want.sure).enumerated() {
            XCTAssertEqual(g, w, accuracy: 0.02, "\(name), square \(s)")
            worst.sure = max(worst.sure, abs(g - w))
        }
    }

    func testReadsEveryPicture() throws {
        let model = try ScanFixtures.model()
        let reads = try ScanFixtures.decode("reads.json", as: Reads.self).reads
        XCTAssertFalse(reads.isEmpty)
        var slowest = (seconds: 0.0, name: "")
        for r in reads {
            let picture = try ScanFixtures.picture(r.name)
            let start = Date()
            let got = BoardReader.read(model, picture)
            let seconds = Date().timeIntervalSince(start)
            if seconds > slowest.seconds { slowest = (seconds, r.name) }
            compare(got, r.read, r.name)
        }
        print("reader: worst corner \(worst.corner) px, sureness \(worst.sure); slowest \(slowest)")
    }

    func testReadsPlacedCorners() throws {
        let model = try ScanFixtures.model()
        let placed = try ScanFixtures.decode("reads.json", as: Reads.self).placed
        XCTAssertFalse(placed.isEmpty)
        for (i, p) in placed.enumerated() {
            let corners = p.given.map { ScanPoint(x: $0.x, y: $0.y) }
            let got = BoardReader.read(model, try ScanFixtures.picture(p.name), corners: corners)
            compare(got, p.read, "\(p.name), placed \(i)")
        }
        print("reader, placed: worst corner \(worst.corner) px, sureness \(worst.sure)")
    }

    func testNetworks() throws {
        let want = try ScanFixtures.decode("network.json", as: Network.self)
        let board = try XCTUnwrap(Data(base64Encoded: want.board)).map(Float.init)
        XCTAssertEqual(board.count, 256 * 256)
        let model = try ScanFixtures.model()
        let got = model.classify(board)
        XCTAssertEqual(got.count, want.probs.count)
        let worst = zip(got, want.probs).map { abs(Double($0) - $1) }.max() ?? 1
        XCTAssertLessThan(worst, 0.01)
        print("networks: worst likelihood off by \(worst)")
        // Some squares alone, a full batch and a part of one: the same answers.
        let some = Array(stride(from: 63, through: 0, by: -3))
        let part = model.classify(board, squares: some)
        for s in 0..<64 {
            for c in 0..<13 {
                XCTAssertEqual(
                    part[s * 13 + c], some.contains(s) ? got[s * 13 + c] : 0, accuracy: 1e-4)
            }
        }
    }

    // Any number of networks, whole.
    func testModelFile() throws {
        let file = try Data(
            contentsOf: RepoFiles.root.appendingPathComponent("packages/scan/model/tiles.bin"))
        XCTAssertNil(TileModel(data: Data()))
        XCTAssertNil(TileModel(data: file.dropLast(2)))
        let board = [Float](repeating: 200, count: 256 * 256)
        let once = try XCTUnwrap(TileModel(data: file)).classify(board)
        let twice = try XCTUnwrap(TileModel(data: file + file)).classify(board)
        for (a, b) in zip(once, twice) { XCTAssertEqual(a, b, accuracy: 1e-5) }
    }

    // Corners dragged anywhere, and pictures too small or badly made, never crash.
    func testOddPicturesAndCorners() throws {
        let model = try ScanFixtures.model()
        let picture = GrayPicture(
            data: (0..<200 * 90).map { Float(($0 * 7919) % 256) }, width: 200, height: 90)
        let p = { (x: Double, y: Double) in ScanPoint(x: x, y: y) }
        let bad: [[ScanPoint]] = [
            [], [p(0, 0)], [p(5, 5), p(5, 5), p(5, 5), p(5, 5)],
            [p(0, 0), p(50, 50), p(100, 100), p(150, 150)],
            [p(0, 0), p(80, 80), p(80, 0), p(0, 80)],  // crossed
            [p(0, 0), p(80, 0), p(10, 10), p(0, 80)],  // one pushed in
            [p(.nan, 0), p(80, 0), p(80, 80), p(0, 80)],
        ]
        for corners in bad {
            XCTAssertFalse(BoardReader.read(model, picture, corners: corners).found)
            XCTAssertEqual(
                BoardReader.flatten(picture, corners, size: 8),
                [Float](repeating: 128, count: 64))
        }
        let outside = [p(-90, -40), p(290, -10), p(270, 130), p(-30, 99)]
        XCTAssertEqual(BoardReader.read(model, picture, corners: outside).sure.count, 64)
        XCTAssertEqual(BoardReader.flatten(picture, outside, size: 512).count, 512 * 512)
        for (width, height) in [(0, 0), (1, 1), (31, 400), (32, 32), (1600, 33), (33, 1600)] {
            let flat = GrayPicture(
                data: [Float](repeating: 90, count: width * height), width: width, height: height)
            let read = BoardReader.read(model, flat)
            XCTAssertFalse(read.found)
            XCTAssertEqual(read.placement, "8/8/8/8/8/8/8/8")
        }
        let short = GrayPicture(data: [1, 2, 3], width: 100, height: 100)
        XCTAssertFalse(BoardReader.read(model, short).found)
    }
}
