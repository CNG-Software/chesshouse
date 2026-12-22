// The app entry: the three tabs, the appearance setting and the launch king. The DEBUG board
// harness (launch argument -boardHarness) replaces the root for BoardUITests.
import SwiftUI

@main
struct ChesshouseApp: App {
    @AppStorage("appearance") private var appearance = "dark"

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

    private var root: some View {
        ZStack {
            RootView()
            LaunchKing()
        }
        .tint(Color.ch(.primary))
        .preferredColorScheme(colorScheme)
    }

    // Dark is the default, like the site; System follows the OS.
    private var colorScheme: ColorScheme? {
        switch appearance {
        case "light": .light
        case "system": nil
        default: .dark
        }
    }
}
