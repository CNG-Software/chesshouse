// swift-tools-version: 5.10
// The app's portable core (content, learning rules, progress, sync engine, reminder times) and
// its unit tests, built as a package so CI runs them on Linux: `swift test --package-path
// apps/ios`. The app target compiles the same files itself; this lists them, nothing moves.
// Tools 5.10 keeps Swift 5 mode everywhere, as in the app target, including the test
// discovery SwiftPM generates on Linux. The UI tests (ChesshouseUITests) need the iPhone simulator and run in Xcode.
import PackageDescription

let package = Package(
    name: "ChesshouseCore",
    platforms: [.macOS(.v14), .iOS(.v17)],
    dependencies: [
        .package(url: "https://github.com/open-spaced-repetition/swift-fsrs", exact: "6.0.0")
    ],
    targets: [
        .target(
            name: "ChesshouseCore",
            dependencies: [.product(name: "FSRS", package: "swift-fsrs")],
            path: "Chesshouse",
            exclude: [
                "Account", "App", "Assets.xcassets", "Board", "Design", "Info.plist",
                "Resources", "Screens", "Games/ChessComClient.swift",
                "Games/CloudEvalClient.swift", "Games/Generated",
                "Notify/ReminderScheduler.swift",
                "Notify/RemindersSettingsSection.swift",
            ],
            sources: [
                "Content/Content.swift",
                "Content/OpeningSearch.swift",
                "Content/Puzzle.swift",
                "Content/PuzzleSession.swift",
                "Content/StarterRepertoire.swift",
                "Games/GameInsights.swift",
                "Games/GameReplay.swift",
                "Games/GamesLoad.swift",
                "Games/MoveVerdict.swift",
                "Games/OpeningNames.swift",
                "Games/OpeningReview.swift",
                "Notify/Reminders.swift",
                "Progress/JSONValue.swift",
                "Progress/ProgressRules.swift",
                "Progress/ProgressState.swift",
                "Progress/ProgressStore.swift",
                "Progress/ProgressSync.swift",
                "Progress/PuzzleRules.swift",
                "Progress/PuzzleSync.swift",
                "Progress/PuzzleText.swift",
                "Progress/RepertoireDrill.swift",
            ]
        ),
        .testTarget(
            name: "ChesshouseCoreTests",
            dependencies: ["ChesshouseCore"],
            path: "ChesshouseTests"
        ),
    ]
)
