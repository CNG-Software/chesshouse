// The app entry: the tabs, the appearance setting and the launch king, plus Spotlight (indexed
// at launch, results opened here). The DEBUG board harness (launch argument -boardHarness)
// replaces the root for BoardUITests.
import CoreSpotlight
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
        .task { Spotlight.indexIfNeeded() }
        .onContinueUserActivity(CSSearchableItemActionType) { activity in
            if let id = activity.userInfo?[CSSearchableItemActivityIdentifier] as? String {
                Spotlight.open(id)
            }
        }
    }
}
