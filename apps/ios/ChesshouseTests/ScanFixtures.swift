// The diagram reader's test pictures and weights, read in place from the repository
// (scripts/lib/scan-fixtures.ts writes and describes them). Nothing about them is copied here:
// they are written again whenever the weights get better.
import XCTest

@testable import ChesshouseCore

enum ScanFixtures {
    private static let folder = RepoFiles.root.appendingPathComponent("fixtures/scan")

    static func model() throws -> TileModel {
        try XCTUnwrap(
            TileModel(
                data: Data(
                    contentsOf: RepoFiles.root.appendingPathComponent(
                        "packages/scan/model/tiles.bin"))))
    }

    static func decode<T: Decodable>(_ file: String, as type: T.Type) throws -> T {
        try JSONDecoder().decode(
            T.self, from: Data(contentsOf: folder.appendingPathComponent(file)))
    }

    // An 8-bit PGM: "P5", the size, "255", then the pixels.
    static func picture(_ name: String) throws -> GrayPicture {
        let file = try Data(contentsOf: folder.appendingPathComponent("\(name).pgm"))
        var lines: [String] = []
        var at = file.startIndex
        while lines.count < 3 {
            let end = try XCTUnwrap(file[at...].firstIndex(of: 10), name)
            lines.append(String(decoding: file[at..<end], as: UTF8.self))
            at = end + 1
        }
        let size = lines[1].split(separator: " ").compactMap { Int($0) }
        XCTAssertEqual([lines[0], lines[2]], ["P5", "255"], name)
        let data = file[at...].map(Float.init)
        XCTAssertEqual(size.count, 2, name)
        XCTAssertEqual(data.count, size.reduce(1, *), name)
        return GrayPicture(data: data, width: size[0], height: size[1])
    }
}
