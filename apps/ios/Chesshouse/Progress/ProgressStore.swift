// THE place learner progress is read and written in the app (non-negotiable 5; the twin of
// apps/web/lib/progress.ts). The state lives in a JSON file in Application Support, the web's
// exact ProgressState v1, always. When signed in, ProgressSync (private to this store) mirrors
// each change to Supabase through `onLocalChange` and merges account progress in via `replace`.
import Foundation
import Observation

@MainActor @Observable final class ProgressStore {
    static let shared = ProgressStore()

    // DEBUG builds may replace it (time travel in UI tests).
    @ObservationIgnored var now: () -> Date
    private(set) var state: ProgressState

    // For ProgressSync only: called after each local write with the line keys that changed and
    // whether the account-wide row (lastOpened, repertoire, chesscom) changed.
    @ObservationIgnored var onLocalChange:
        ((_ changedKeys: [String], _ learnerChanged: Bool) -> Void)?
    // The same for puzzles, with the ids that changed. Separate, because they sync on their own.
    @ObservationIgnored var onPuzzleChange: ((_ changedIds: [String]) -> Void)?
    // For ProgressSync only: `reset()` also clears the account (the web's clearRemote).
    @ObservationIgnored var onReset: (() -> Void)?

    @ObservationIgnored private let fileURL: URL

    init(fileURL: URL? = nil, now: @escaping () -> Date = Date.init) {
        let url = fileURL ?? Self.defaultFileURL()
        self.fileURL = url
        self.now = now
        self.state = Self.load(url)
    }

    static func defaultFileURL() -> URL {
        let dir =
            FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
            ?? FileManager.default.temporaryDirectory
        return dir.appendingPathComponent("progress.v1.json")
    }

    // A missing, unreadable, junk or unknown-version file starts fresh, like parse().
    private static func load(_ url: URL) -> ProgressState {
        guard let data = try? Data(contentsOf: url) else { return .empty }
        return ProgressRules.parse(String(decoding: data, as: UTF8.self))
    }

    private func save(_ next: ProgressState) {
        state = next
        do {
            try FileManager.default.createDirectory(
                at: fileURL.deletingLastPathComponent(), withIntermediateDirectories: true)
            let data = try JSONEncoder().encode(next)
            try data.write(
                to: fileURL,
                options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
        } catch {
            // Disk full or unwritable: progress just isn't saved this time (as on the web).
        }
    }

    private func write(_ update: (ProgressState, Date) -> ProgressState) {
        let prev = state
        let next = update(prev, now())
        save(next)
        onLocalChange?(
            ProgressRules.changedKeys(prev, next), ProgressRules.learnerChanged(prev, next))
        let puzzles = ProgressRules.changedPuzzles(prev, next)
        if !puzzles.isEmpty { onPuzzleChange?(puzzles) }
    }

    // MARK: - Reads

    func status(_ key: String) -> LineStatus {
        ProgressRules.statusOf(state.lines[key], now: now())
    }
    func inRepertoire(_ slug: String) -> Bool { ProgressRules.inRepertoire(state, slug) }
    func repertoireSlugs() -> [String] { ProgressRules.repertoireSlugs(state) }
    func dueKeys() -> [String] { ProgressRules.dueKeys(state, now: now()) }
    func upcomingDue(limit: Int) -> [Date] {
        ProgressRules.upcomingDue(state, now: now(), limit: limit)
    }
    func troubleSpots() -> [TroubleSpot] { ProgressRules.troubleSpots(state) }
    // The linked Chess.com account, if any (`username` nil after an unlink).
    var chessCom: ChessComLink? { state.chesscom }

    func duePuzzles() -> [PuzzleRef] { ProgressRules.duePuzzles(state, now: now()) }
    // What to play next from some openings' puzzles; `size` nil for all of it.
    func pickPuzzles(_ sets: [PuzzleSet], size: Int?) -> [PuzzleRef] {
        ProgressRules.pickPuzzles(state, sets, now: now(), size: size)
    }

    // The repertoire drill's next line among `cands` (RepertoireDrill.targets), skipping the
    // previous round's when there's another.
    func pickRepertoireLine(_ cands: [DrillTarget], avoid: String?) -> DrillTarget? {
        RepertoireDrill.pickLine(
            cands, state: state, now: now(), rand: { Double.random(in: 0..<1) }, avoid: avoid)
    }

    // MARK: - Writes

    func markLearned(_ key: String) { write { ProgressRules.withLearned($0, key, now: $1) } }

    func recordDrill(_ key: String, _ result: DrillResult) {
        write { ProgressRules.withDrill($0, key, result, now: $1) }
    }

    func recordPractice(_ key: String, _ result: PracticeResult) {
        write { ProgressRules.withPractice($0, key, result, now: $1) }
    }

    func toggleRepertoire(_ slug: String) {
        write {
            ProgressRules.withRepertoire(
                $0, slug, on: !ProgressRules.inRepertoire($0, slug), now: $1)
        }
    }

    func markOpened(_ slug: String) { write { ProgressRules.withOpened($0, slug, now: $1) } }

    func dropTrouble(_ key: String, ply: Int) {
        write { ProgressRules.withoutTrouble($0, key, ply: ply, now: $1) }
    }

    // One try at a puzzle, recorded once it's decided: `clean` false at the first wrong move or
    // shown answer, true when it's solved without either.
    func recordPuzzle(_ ref: PuzzleRef, clean: Bool) {
        write { ProgressRules.withPuzzle($0, ref, clean: clean, now: $1) }
    }

    // Links a Chess.com username ("Your games"); nil or empty unlinks, keeping any spots added.
    func linkChessCom(_ username: String?) {
        write { ProgressRules.withChessCom($0, username, now: $1) }
    }

    // Adds the learner's own exits from their games as trouble spots, and marks the games up to
    // `through` (the newest analysed game's end time) as imported. No-op when nothing is linked.
    func addGameHoles(_ spots: [HoleSpot], through: String) {
        write { ProgressRules.withGameHoles($0, spots, through: through, now: $1) }
    }

    // Starts over everywhere: this device and, when signed in, the account.
    func reset() {
        write { _, _ in .empty }
        onReset?()
    }

    // For ProgressSync only: save and publish a merged or downloaded state, without pushing it.
    func replace(_ next: ProgressState) { save(next) }
}
