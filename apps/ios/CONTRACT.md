# iOS app contract

The native app's shared interfaces. Teammates build against this file and the lead-written Swift files it names. Change it only through the lead.

## Ground rules

- **No chess rules in Swift for lessons and drills.** The legality of a learner move is `step.legal.contains(uci)`, where `legal` is computed by the content build with chess.js. The opponent's moves are the line's next step. The board needs only FEN parsing (placing pieces) and UCI square maths, both trivial and allowed. Two places know the rules, and both must reproduce chess.js on the vectors. The free Analysis board (`Analysis/BoardPosition.swift`, below) lets both sides play any legal move. `Games/GameReplay.swift` turns a recorded Chess.com game's SAN into positions for the game viewer, and Lichess's evaluation lines (UCI, castling as king-takes-rook) into standard UCI and SAN, never judges a learner's move, and must reproduce chess.js on the `replay` and `line` parity vectors (including chess.js's en-passant FEN field, written only when a capture is possible).
- **`ProgressStore` is the only code that reads or writes learner state** (the twin of `apps/web/lib/progress.ts`). `ProgressSync` is private to it.
- **Colours** come only from `Color.ch(_:)`, `Boards` and `PieceSets` (`Design/Palette.swift`), which read the generated theme. No raw hex in views.
- **Licences:** only MIT, BSD, Apache-2.0, CC0, CC BY or OFL. No GPL.
- **Run commands in the foreground** and never wait on a Monitor. Don't start simulators or dev servers unless your brief says so; the lead tests.
- **Build check:**

    ```
    DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer xcodebuild -project apps/ios/Chesshouse.xcodeproj -scheme Chesshouse -destination 'platform=iOS Simulator,id=A927D028-32A2-4DD6-9F5A-957B2090DA64' -derivedDataPath <your scratch dir> build
    ```

    For the unit tests, `swift test --package-path apps/ios` (after `generate`); `test` instead of `build` runs the UI tests. Use your own `-derivedDataPath` so parallel builds don't collide.

- **The project uses synchronized folders.** Drop a `.swift` file into `apps/ios/Chesshouse/<Folder>/` and it compiles; never edit `project.pbxproj` (report to the lead instead).
- **Swift style:** `swift format` (4 spaces, width 100). Comments say why, as in the web code.

## Lead-written files (read, don't change)

- `Chesshouse/Content/Content.swift`: `Opening`, `Line`, `Step` (with `legal`), `Arrow`, `Highlight`, `lineKey(slug, id)`, and `ContentStore.shared` (`openings`, `opening(_:)`, `line(forKey:)`).
- `Chesshouse/Progress/ProgressState.swift`:
    - `ProgressState` and its parts, the exact web JSON;
    - `MoveRef`, `DrillResult`, `PracticeResult`, `TroubleSpot`, `LineStatus`;
    - `ISODate.string/parse`, which writes `2026-01-01T09:10:00.000Z` like JS `toISOString()`.
- `Chesshouse/Design/Palette.swift`: `RGBA`, `BoardTheme`, `PieceSetInfo`, `Token`, `Color.ch(_:)`, `Boards.theme(_:)`, `PieceSets.imageName(set:piece:)`.

## Generated inputs (`pnpm --filter @chesshouse/ios generate`, git-ignored)

- **`Chesshouse/Resources/Generated/openings.json`:** the app JSON (`Opening[]` plus `legal` on learner steps).
- **`Chesshouse/Resources/Generated/Pieces.xcassets/`:**
    - one imageset per piece, named `<set>-<key>` (keys `wK wQ wR wB wN wP bK bQ bR bB bN bP`), holding the SVG with `"preserves-vector-representation": true`;
    - plus `Chesshouse/Resources/Generated/PieceLicenses/<set>-LICENSE.txt`.
- **`Chesshouse/Design/Generated/Theme.generated.swift`:** exactly this API (the lead's stub shows the shape):

    ```swift
    enum GeneratedTheme {
        static let dark: [String: RGBA]    // keys = Token raw values (CSS variable names without "--")
        static let light: [String: RGBA]   // Light's own values merged over Dark's
        static let boards: [BoardTheme]    // BOARDS order, default first
        static let defaultBoard: String    // "walnut"
        static let pieceSets: [PieceSetInfo] // PIECE_SETS order
        static let defaultPieces: String   // "classic"
    }
    ```

- **No copy for the tests.** The unit tests read `fixtures/progress-vectors.json` and `Chesshouse/Resources/Generated/openings.json` in place (`ChesshouseTests/RepoFiles.swift`).

The fonts are committed in `Chesshouse/Resources/Fonts/` (OFL) and registered in `Info.plist`. Their family names are `"Newsreader"` and `"Inter"`; both are variable fonts, so use `.custom(_:size:relativeTo:)` with `.weight(...)`.

## ProgressStore (`core`) — the API everyone else calls

```swift
@MainActor @Observable final class ProgressStore {
    static let shared: ProgressStore
    init(fileURL: URL? = nil, now: @escaping () -> Date = Date.init)  // file in Application Support by default
    var now: () -> Date                     // DEBUG builds may replace it (time travel in UI tests)
    private(set) var state: ProgressState   // observe this
    func status(_ key: String) -> LineStatus
    func markLearned(_ key: String)
    func recordDrill(_ key: String, _ result: DrillResult)
    func recordPractice(_ key: String, _ result: PracticeResult)
    func toggleRepertoire(_ slug: String)
    func inRepertoire(_ slug: String) -> Bool
    func repertoireSlugs() -> [String]
    func markOpened(_ slug: String)
    func dropTrouble(_ key: String, ply: Int)
    func dueKeys() -> [String]              // most overdue first, like the web
    func upcomingDue(limit: Int) -> [Date]  // future due dates, soonest first (reminders, widget)
    func troubleSpots() -> [TroubleSpot]
    func reset()
    // For ProgressSync only:
    func replace(_ next: ProgressState)     // save + publish, no push
    var onLocalChange: ((_ changedKeys: [String], _ learnerChanged: Bool) -> Void)?
    var onReset: (() -> Void)?             // after reset(): ProgressSync clears the account (the web's clearRemote)
}

// Pure rules, named after progress.ts's exports; the parity tests call these directly.
enum ProgressRules {
    static func parse(_ raw: String?) -> ProgressState
    static func gradeFor(mistakes: Int, revealed: Int) -> Int          // ts-fsrs Rating 1...4
    static func statusOf(_ p: LineProgress?, now: Date) -> LineStatus
    static func withLearned(_ s: ProgressState, _ key: String, now: Date) -> ProgressState
    static func withOpened(_ s: ProgressState, _ slug: String, now: Date) -> ProgressState
    static func withRepertoire(_ s: ProgressState, _ slug: String, on: Bool, now: Date) -> ProgressState
    static func withDrill(_ s: ProgressState, _ key: String, _ r: DrillResult, now: Date) -> ProgressState
    static func withPractice(_ s: ProgressState, _ key: String, _ r: PracticeResult, now: Date) -> ProgressState
    static func withoutTrouble(_ s: ProgressState, _ key: String, ply: Int, now: Date) -> ProgressState
    static func troubleSpots(_ s: ProgressState) -> [TroubleSpot]
    static func dueKeys(_ s: ProgressState, now: Date) -> [String]
    static func upcomingDue(_ s: ProgressState, now: Date, limit: Int) -> [Date]
    static func merge(local: ProgressState, remote: ProgressState) -> ProgressState
    static func toRow(_ key: String, _ p: LineProgress) -> LineRow
    static func fromRows(_ rows: [LineRow], lastOpened: LastOpened?, repertoire: [String: RepertoireMark]?) -> ProgressState
    static func fromRows(_ rows: [LineRow], rawLastOpened: JSONValue?, rawRepertoire: JSONValue?) -> ProgressState  // the learner row's raw JSON, cleaned like the web
    static func changedKeys(_ prev: ProgressState, _ next: ProgressState) -> [String]
    static func learnerChanged(_ prev: ProgressState, _ next: ProgressState) -> Bool
}
struct LineRow: Codable, Equatable { let line_key: String; let learned_at: String?; let card: StoredCard?; let last_drill: LastDrill?; let trouble: Trouble? }
```

**FSRS:** swift-fsrs 6 with exactly ts-fsrs 6's defaults as Chesshouse uses them (`fsrs({ enable_fuzz: false })`):

- `request_retention` 0.9;
- `maximum_interval` 36500;
- `enable_short_term` true;
- `learning_steps` ["1m","10m"], `relearning_steps` ["10m"];
- `w` = `[0.212,1.2931,2.3065,8.2956,6.4133,0.8334,3.0194,0.001,1.8722,0.1666,0.796,1.4835,0.0614,0.2629,1.6483,0.6014,1.8729,0.5425,0.0912,0.0658,0.1542]`.

## Parity vectors (`parity` writes, `core` replays) — `fixtures/progress-vectors.json`

```json
{ "version": 1, "generatedBy": "scripts/gen-progress-vectors.ts",
  "cases": [
    { "name": "…", "kind": "sequence", "start": ProgressState,
      "ops": [ {"op":"drill","key":"…","at":ISO,"result":{"mistakes":0,"revealed":0,"missed":[MoveRef],"played":[MoveRef]}},
               {"op":"practice","key":"…","at":ISO,"result":{"missed":[…],"played":[…]}},
               {"op":"learned","key":"…","at":ISO}, {"op":"opened","slug":"…","at":ISO},
               {"op":"repertoire","slug":"…","on":true,"at":ISO}, {"op":"dropTrouble","key":"…","ply":3,"at":ISO} ],
      "expect": ProgressState,
      "checks": [ {"at":ISO, "dueKeys":["…"], "troubleSpots":[TroubleSpot],
                   "status":{"<key>":{"kind":"new"|"due"|"scheduled","date":ISO,"state":"learning"|"review"}}} ] },
    { "name": "…", "kind": "merge", "local": ProgressState, "remote": ProgressState, "expect": ProgressState },
    { "name": "…", "kind": "grade", "mistakes": 1, "revealed": 0, "expect": 3 },
    { "name": "…", "kind": "parse", "raw": "…" | null, "expect": ProgressState },
    { "name": "…", "kind": "rows", "state": ProgressState, "rows": [LineRow], "lastOpened": …, "repertoire": … },
    { "name": "…", "kind": "fromRows", "rows": [LineRow], "lastOpened": …, "repertoire": …, "expect": ProgressState }
  ] }
```

- **A `rows` case** asserts both directions: `toRow` of each line equals `rows`, and `fromRows(rows, …)` equals `state`.
- **A `fromRows` case** is one direction only. It covers malformed rows that `fromRows` drops or cleans: an empty `line_key`, non-ISO dates, bad trouble marks. Its rows are always decodable as `LineRow` (value-level junk, never wrong JSON types).
- **`progress.ts` has no `upcomingDue`,** so the vectors never include it; Swift tests `upcomingDue` on its own.
- **Parse vectors only use lines whose fields are well-typed.** The TS `parse` keeps a line's card, `learnedAt` and `lastDrill` verbatim, and Swift's typed decode can't mirror junk types there.

**Matching:**

- strings, ints and bools exactly;
- `stability` and `difficulty` within 1e-6;
- dates exactly, as ISO strings with milliseconds.

## Board (`board`) — API used by screens

```swift
struct BoardView: View {
    init(fen: String, orientation: Side,
         interaction: BoardInteraction = .none,       // .none, or .play(legal: [String], onMove: (String) -> Bool)
         lastMove: String? = nil,                      // UCI
         arrows: [Arrow] = [], highlights: [Highlight] = [],
         flash: BoardFlash? = nil,                     // (square, good: Bool, id) — the drill's feedback
         shake: Int = 0)                               // bump to shake (wrong move)
}
struct MiniBoard: View { init(fen: String, orientation: Side, arrow: Arrow? = nil) }   // static thumbnail
enum Sound { static func play(_ kind: SoundKind) }     // .move, .capture, .wrong; respects the sound setting
enum Haptics { static func play(_ kind: HapticKind) }  // .move, .wrong, .perfect
```

- **Moves:** `onMove` receives a UCI (with the promotion letter when the picker was used) and returns whether the move was accepted. A rejected legal move snaps back; an illegal move (not in `legal`) snaps back without calling `onMove`.
- **Animation:** pieces animate between FENs.
- **Settings:** the board reads `@AppStorage("board")`, `@AppStorage("pieces")` and `@AppStorage("sound")` (defaults: `GeneratedTheme.defaultBoard`, `defaultPieces`, true).
- **Reduced motion:** turns off piece animation, the shake and the flash animation.
- **VoiceOver and tests:** every square has an accessibility label ("e4, white knight" / "e4, empty") and the identifier `square-e4`.

### Board types (defined by `board` in `Board/`)

- `enum BoardInteraction { case none; case play(legal: [String], onMove: (String) -> Bool) }`
- `struct BoardFlash: Equatable { square: String; good: Bool; id: Int }`, plus `init(square:good:)`, which auto-increments `id`. The board fades the tint itself over about 0.7s, so screens never clear it.
- `enum SoundKind { move, capture, wrong }` and `enum HapticKind { move, wrong, perfect }`.
- **Sound:** `BoardView` plays the move or capture sound itself on every FEN change, like the web board. Screens play only `.wrong`, plus all haptics.
- **DEBUG harness:** `BoardHarness` (`BoardHarness.isRequested` checks the `-boardHarness` launch argument). The app root shows it when requested.

## Settings keys (`@AppStorage`)

- `appearance`: "system", "dark" or "light", default "dark" like the site;
- `board`, `pieces`, `sound`;
- `reminders` (Bool, default false);
- `prefs.hideDrillMoves` (Bool), `prefs.welcomed` (Bool): `App/Prefs.swift`.

## Phase 2: app shell, account and reminders

### Routing (`screens` owns `App/AppRouter.swift`)

```swift
enum AppTab: Hashable { case openings, review, games, search }  // games only while GamesConfig.enabled; Settings: a sheet
@MainActor @Observable final class AppRouter {
    static let shared: AppRouter
    var tab: AppTab = .openings
}
```

`AppRouter` also holds one `Navigator` per tab (`openings`, `review`, `games`, `search`), `settingsShown`, `welcomeShown`, and `openOpening(slug)` / `openLine(key)` for links into the app (Spotlight). Each has `path`, `push`, `pop`, `replaceTop` (one game for another), `popToRoot` and `backToOpening(slug)`. There is also a `reviewFinished` flag, and `enum Route { opening(slug), learn(key), drill(key), practice(key, ply:), reviewSession([key]), repertoireDrill }`. The screens' line row view is `LessonLineRow`, so it doesn't clash with `LineRow`. Anyone may set `AppRouter.shared.tab` (for example, a reminder tap opens Review).

### Account, sync and reminders (`account` owns `Account/`, `Notify/`, `Progress/ProgressSync.swift`)

```swift
enum AccountStatus: Equatable { case disabled, loading, guest, signedIn(email: String) }
@MainActor @Observable final class Account {
    static let shared: Account
    private(set) var status: AccountStatus
    func sendCode(to email: String) async -> String?            // nil = sent, else an error message
    func verify(email: String, code: String) async -> String?   // nil = signed in
    func signOut() async
}
enum AppServices { @MainActor static func start() }  // once at launch: sync, reminders, notification taps
struct AccountSettingsSection: View { }   // a Section for the Settings Form
struct RemindersSettingsSection: View { } // a Section for the Settings Form
```

- **Supabase config:** `scripts/export-ios.ts` writes `Chesshouse/Account/Generated/SupabaseConfig.generated.swift` (git-ignored) from `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`. It reads them from the environment, or from `apps/web/.env.local`, and never prints them.
- **No config means guest-only:** `.disabled`, and the app works the same. The publishable key is public by design (it ships in the website bundle). Never use a service-role key.

## Phase 3: UX round (portable files, unit-tested on Linux)

- **`Content/StarterRepertoire.swift`:** `ShelfID` (`.white`, `.e4`, `.d4`; `items(_:)`), the one definition of the three shelves; `StarterPlan` and `StarterRepertoire.pick(_:plan:level:)` for the first run.
- **`Content/OpeningSearch.swift`:** `matches(_:query:)`, `matchingLines(_:query:)`, `contains(_:_:)`, `normalized`, `trimmed`: every query word must appear in one name, ignoring case, accents and punctuation.
- **`Progress/RepertoireDrill.swift`:** `DrillTarget`, `targets`, `lineWeight`, `pickKey`/`pickLine`, `continuationIndex`/`continuation`; `ProgressStore.pickRepertoireLine(_:avoid:)` supplies the random numbers.
- **`Games/GamesLoad.swift`:** when saved games are shown, and the workers that name and analyse games across a refresh. Only leaving or unlinking cancels them.
- **`Games/OpeningReview.swift`:** the viewer's mistake stops and its "no evaluations after" and "no mistakes found up to" rules; the web's are in `components/games/judgements.ts`.
- **App-only:** `App/Prefs.swift`, `App/Site.swift`, `App/Spotlight.swift`; screens `WelcomeView`, `SearchView`, `RepertoireDrillView`, `ShareCard`.

## Analysis and scanning (v1.08)

The free Analysis board and the diagram reader. `apps/web/lib/analysis.ts`, `packages/shared/src/chess.ts` and `packages/scan` are the reference; the Swift twins reproduce `fixtures/analysis-vectors.json` and `fixtures/scan/`. Rules and reading are pure Foundation (Linux-safe, listed in `Package.swift`).

```swift
// Analysis/BoardPosition.swift (chess rules shared with GameReplay's position)
struct BoardPosition: Equatable, Sendable {
    static let start: BoardPosition
    init?(fen: String)                       // any well-formed FEN; nil otherwise
    var fen: String                          // as chess.js writes it
    var epd: String
    var turn: Side
    func legalUcis() -> [String]             // sorted
    func play(uci: String) -> (move: ReplayPly, next: BoardPosition)?   // san with + and #
    var end: PositionEnd?                    // .checkmate, .stalemate, nil
}
enum PositionEnd { case checkmate, stalemate }
enum PositionProblem: String { case noWhiteKing, noBlackKing /* … the web's names */; var text: String }
enum PositionSetup {
    static func possibleCastling(_ placement: String) -> String
    static func fen(placement: String, turn: Side, castling: String) -> String
    static func problem(_ fen: String) -> PositionProblem?
}
// Analysis/AnalysisLine.swift
struct AnalysisLine: Equatable, Sendable {
    let start: String
    private(set) var moves: [ReplayPly]
    private(set) var at: Int
    init(start: String = GameReplay.startFen)
    var fen: String
    func played(uci: String) -> AnalysisLine?   // nil: illegal
    func stepped(to: Int) -> AnalysisLine
}
// Scan/TileNet.swift, Scan/BoardFinder.swift, Scan/BoardReader.swift
struct GrayPicture: Sendable { var data: [Float]; let width: Int; let height: Int }  // 0...255
struct ScanPoint: Equatable, Sendable { var x: Double; var y: Double }
struct BoardRead: Sendable {
    let found: Bool; let corners: [ScanPoint]; let placement: String; let fromBlack: Bool
    let sure: [Double]; let reliable: Bool
}
struct TileModel: Sendable { init?(data: Data) }   // any number of networks
enum BoardReader {
    static let pictureSize = 1600
    static let sure = 0.7
    static func read(_ model: TileModel, _ picture: GrayPicture, corners: [ScanPoint]? = nil) -> BoardRead
    static func flatten(_ picture: GrayPicture, _ corners: [ScanPoint], size: Int = 256) -> [Float]
}
```

`generate` copies the weights to `Resources/Generated/tiles.bin` and their licence to `Resources/Generated/ScanLicenses/fenshot.txt`. The camera, the photo picker and turning a `UIImage` into a `GrayPicture` are app-only files (`Scan/Camera…`, `Scan/PictureLoader.swift`), kept out of `Package.swift`. A picture is never written to disk.
