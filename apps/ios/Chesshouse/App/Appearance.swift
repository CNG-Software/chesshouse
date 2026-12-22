// The appearance setting (Settings → Appearance), the twin of the site's Dark / Light / System.
// The window's interface style is the source of truth: SwiftUI's preferredColorScheme alone
// neither re-applies reliably when the setting changes nor lets System follow the phone again
// after a forced mode, and UIKit-drawn parts (bars, menus, keyboard, status bar) follow the
// window anyway.
import SwiftUI
import UIKit

enum Appearance: String, CaseIterable, Identifiable {
    case dark, light, system

    static let storageKey = "appearance"
    // Dark is the default, like the site; an unknown stored value means Dark too.
    static let fallback = Appearance.dark

    init(stored: String) { self = Appearance(rawValue: stored) ?? .fallback }

    var id: String { rawValue }
    var label: String {
        switch self {
        case .dark: "Dark"
        case .light: "Light"
        case .system: "System"
        }
    }
    var style: UIUserInterfaceStyle {
        switch self {
        case .dark: .dark
        case .light: .light
        case .system: .unspecified
        }
    }
    var colorScheme: ColorScheme? {
        switch self {
        case .dark: .dark
        case .light: .light
        case .system: nil
        }
    }

    // Every window of every connected scene; .unspecified hands the choice back to the phone.
    @MainActor static func apply(_ a: Appearance) {
        for case let scene as UIWindowScene in UIApplication.shared.connectedScenes {
            for window in scene.windows where window.overrideUserInterfaceStyle != a.style {
                window.overrideUserInterfaceStyle = a.style
            }
        }
    }
}

// Wraps the app's root: applies the stored appearance from the first frame, on every change,
// and whenever the scene becomes active (a window SwiftUI recreated starts unspecified). It also
// hides scroll indicators app-wide.
struct AppearanceRoot<Content: View>: View {
    @AppStorage(Appearance.storageKey) private var stored = Appearance.fallback.rawValue
    @Environment(\.scenePhase) private var scenePhase
    @ViewBuilder let content: () -> Content

    var body: some View {
        let appearance = Appearance(stored: stored)
        content()
            // No scroll indicators anywhere, like the website on touch screens; it's an
            // environment value, so every List, Form and ScrollView in every tab inherits it.
            .scrollIndicators(.never)
            .preferredColorScheme(appearance.colorScheme)
            .onAppear { Appearance.apply(appearance) }
            .onChange(of: stored) { Appearance.apply(Appearance(stored: stored)) }
            .onChange(of: scenePhase) { _, phase in
                if phase == .active { Appearance.apply(Appearance(stored: stored)) }
            }
    }
}
