// DEBUG-only launch arguments for UI tests: `-uitestResetProgress` starts from empty progress,
// and `-uitestClockOffsetDays N` moves the progress clock N days ahead (time travel to make
// lines due). Release builds ignore them.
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
