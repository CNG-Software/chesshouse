// DEBUG-only launch arguments for UI tests: `-uitestResetProgress` starts from empty progress,
// and `-uitestClockOffsetDays N` moves the progress clock N days ahead (time travel to make
// lines due), and `-uitestAppearance dark|light|system` stores that appearance before launch (a
// plain `-appearance` argument would pin the setting, since arguments outrank stored values), and
// `-uitestSkipWelcome` marks the first run as seen so its cover never shows. Release builds
// ignore them.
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
        #endif
    }

    static var isUITest: Bool {
        #if DEBUG
            ProcessInfo.processInfo.arguments.contains { $0.hasPrefix("-uitest") }
        #else
            false
        #endif
    }
}
