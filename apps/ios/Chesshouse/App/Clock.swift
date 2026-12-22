// The time that due dates are measured against, observable so views re-read it: it ticks every
// 30 seconds while the app is open (the web's useNow refreshes as often) and when the app comes
// back to the front. Views that show due-dependent things read `Clock.shared.now`, which is
// ProgressStore's clock (DEBUG builds may shift it for UI tests).
import Observation
import SwiftUI

@MainActor @Observable final class Clock {
    static let shared = Clock()
    private var tick = 0

    var now: Date {
        _ = tick  // the observation hook: reading `now` re-renders on every tick
        return ProgressStore.shared.now()
    }

    func refresh() { tick += 1 }

    // Runs for as long as the calling view's task: RootView, for the app's life.
    func run() async {
        while !Task.isCancelled {
            try? await Task.sleep(for: .seconds(30))
            tick += 1
        }
    }
}
