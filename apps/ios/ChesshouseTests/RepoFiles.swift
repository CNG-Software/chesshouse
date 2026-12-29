// Files the unit tests read in place from the repository, found from this file's own path:
// they run as a Swift package (apps/ios/Package.swift), with no app bundle.
import Foundation

enum RepoFiles {
    // apps/ios/ChesshouseTests/RepoFiles.swift → the repository root.
    static let root = URL(fileURLWithPath: #filePath)
        .deletingLastPathComponent()  // ChesshouseTests
        .deletingLastPathComponent()  // apps/ios
        .deletingLastPathComponent()  // apps
        .deletingLastPathComponent()

    static let vectorsJSON = root.appendingPathComponent("fixtures/progress-vectors.json")

    // Written by pnpm --filter @chesshouse/ios generate.
    static let openingsJSON = root.appendingPathComponent(
        "apps/ios/Chesshouse/Resources/Generated/openings.json")
    static let puzzlesJSON = root.appendingPathComponent(
        "apps/ios/Chesshouse/Resources/Generated/puzzles.json")
    static let puzzleIdsJSON = root.appendingPathComponent(
        "apps/ios/Chesshouse/Resources/Generated/puzzle-ids.json")
}
