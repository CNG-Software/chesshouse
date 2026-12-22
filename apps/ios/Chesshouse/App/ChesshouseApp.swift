// The app entry: the three tabs, the appearance setting and the launch king. The DEBUG board
// harness (launch argument -boardHarness) replaces the root for BoardUITests.
import SwiftUI

@main
struct ChesshouseApp: App {
    init() {
        UIFonts.applyNavigationTitles()
        DebugLaunch.apply()
        AppServices.start()  // the account, progress sync, reminders and notification taps
    }

    var body: some Scene {
        WindowGroup {
            #if DEBUG
                if BoardHarness.isRequested {
                    BoardHarness()
                } else {
                    root
                }
            #else
                root
            #endif
        }
    }

    // The appearance (Dark by default, like the site) is applied by AppearanceRoot.
    private var root: some View {
        AppearanceRoot {
            ZStack {
                RootView()
                LaunchKing()
            }
            .tint(Color.ch(.primary))
        }
    }
}
