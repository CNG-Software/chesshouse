// DEBUG-only launch arguments for UI tests: `-uitestResetProgress` starts from empty progress,
// and `-uitestClockOffsetDays N` moves the progress clock N days ahead (time travel to make
// lines due), and `-uitestAppearance dark|light|system` stores that appearance before launch (a
// plain `-appearance` argument would pin the setting, since arguments outrank stored values), and
// `-uitestSkipWelcome` marks the first run as seen so its cover never shows. For the Analysis tab,
// `-uitestAnalysis` opens on it, `-uitestAnalysisFen <fen>` starts its board from a position,
// `-uitestAnalysisMoves "e2e4 e7e5"` plays moves on it, `-uitestAnalysisSetup scan|byHand` opens
// the camera or the position editor over it, and `-uitestScanPicture <path>` (with `scan`) reads a
// picture file as if it had been chosen, since the simulator has no camera. Release builds ignore
// them.
import Foundation

enum DebugLaunch {
    @MainActor static func apply() {
        #if DEBUG
            let args = ProcessInfo.processInfo.arguments
            if args.contains("-uitestResetProgress") {
                ProgressStore.shared.reset()
            }
            if let i = args.firstIndex(of: "-uitestClockOffsetDays"), i + 1 < args.count,
                let days = Double(args[i + 1])
            {
                let offset = days * 86_400
                ProgressStore.shared.now = { Date().addingTimeInterval(offset) }
            }
            if let i = args.firstIndex(of: "-uitestAppearance"), i + 1 < args.count {
                UserDefaults.standard.set(args[i + 1], forKey: Appearance.storageKey)
            }
            if args.contains("-uitestSkipWelcome") {
                UserDefaults.standard.set(true, forKey: Prefs.welcomedKey)
            }
            applyAnalysis(args)
        #endif
    }

    #if DEBUG
        @MainActor private static var scanPicture: URL?

        @MainActor private static func applyAnalysis(_ args: [String]) {
            func value(_ name: String) -> String? {
                args.firstIndex(of: name).flatMap { $0 + 1 < args.count ? args[$0 + 1] : nil }
            }
            guard args.contains(where: { $0.hasPrefix("-uitestAnalysis") }) else { return }
            let board = AnalysisModel.shared
            AppRouter.shared.tab = .analysis
            if let fen = value("-uitestAnalysisFen") {
                board.start(from: fen, orientation: .white)
            }
            for uci in (value("-uitestAnalysisMoves") ?? "").split(separator: " ") {
                board.play(String(uci))
            }
            board.setup = value("-uitestAnalysisSetup").flatMap(AnalysisSetup.init)
            scanPicture = value("-uitestScanPicture").map { URL(fileURLWithPath: $0) }
        }

        // Handed over once, so the next "Scan a diagram" starts like any other.
        @MainActor static func takeScanPicture() -> Data? {
            defer { scanPicture = nil }
            return scanPicture.flatMap { try? Data(contentsOf: $0) }
        }
    #endif

    static var isUITest: Bool {
        #if DEBUG
            ProcessInfo.processInfo.arguments.contains { $0.hasPrefix("-uitest") }
        #else
            false
        #endif
    }
}
