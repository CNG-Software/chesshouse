// The tab bar: Openings, Review (badged with the due count), Games (only while GamesConfig.enabled),
// Analysis and iOS 26's separate Search tab, each its own NavigationStack. Five is the most an
// iPhone's tab bar holds: a sixth would fold the last ones into "More". iOS 26 draws the bar in
// Liquid Glass and shrinks it on scroll. Settings opens as a sheet from the profile button on each
// tab's root screen, and the first run (WelcomeView) covers the app once, after the launch king.
import SwiftUI

struct RootView: View {
    @Bindable private var router = AppRouter.shared
    private let store = ProgressStore.shared
    private let clock = Clock.shared
    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    // The first run is decided once per process, after the launch king.
    @MainActor private static var welcomeChecked = false

    var body: some View {
        // Due counts depend on the clock as well as the progress, so the badge re-reads it on
        // each tick and catches lines that fall due while the app is open.
        let _ = clock.now
        TabView(selection: $router.tab) {
            Tab("Openings", systemImage: "book", value: AppTab.openings) {
                TabStack(nav: router.openings) { OpeningsListView() }
            }
            Tab("Review", systemImage: "calendar.badge.checkmark", value: AppTab.review) {
                TabStack(nav: router.review) { ReviewView() }
            }
            .badge(store.dueKeys().filter { ContentStore.shared.line(forKey: $0) != nil }.count)
            if GamesConfig.enabled {
                Tab("Games", systemImage: "checkerboard.rectangle", value: AppTab.games) {
                    TabStack(nav: router.games) { YourGamesView() }
                }
            }
            Tab("Analysis", systemImage: "arrow.triangle.branch", value: AppTab.analysis) {
                TabStack(nav: router.analysis) { AnalysisView() }
            }
            Tab(value: AppTab.search, role: .search) {
                TabStack(nav: router.search) { SearchView() }
            }
        }
        .tabBarMinimizeBehavior(.onScrollDown)
        // The Settings sheet presents from here, or from the first run while that covers the
        // app ("I have an account"): one presenter at a time, never both.
        .sheet(isPresented: settingsBinding(whileWelcome: false)) { SettingsSheet() }
        .fullScreenCover(isPresented: $router.welcomeShown) {
            WelcomeView()
                .sheet(isPresented: settingsBinding(whileWelcome: true)) { SettingsSheet() }
        }
        .task { await clock.run() }
        .task { await checkWelcome() }
        // Progress arriving while the first run shows (a sign-in, or a sync that was slower
        // than the launch king) means it isn't a first run: close it, and any sheet on it.
        .onChange(of: store.state.lines.isEmpty && store.repertoireSlugs().isEmpty) { _, empty in
            if !empty && router.welcomeShown {
                router.settingsShown = false
                router.welcomeShown = false
            }
        }
        .onChange(of: scenePhase) { _, phase in if phase == .active { clock.refresh() } }
        // "Review done" is for the review just finished: leaving the tab clears it.
        .onChange(of: router.tab) { old, _ in
            if old == .review { router.reviewFinished = false }
            // The camera and the check screen cover the whole app: a reminder tap or a Spotlight
            // result must not open its screen underneath them.
            if old == .analysis { AnalysisModel.shared.setup = nil }
        }
    }

    private func settingsBinding(whileWelcome: Bool) -> Binding<Bool> {
        Binding(
            get: { router.settingsShown && router.welcomeShown == whileWelcome },
            set: { router.settingsShown = $0 })
    }

    // The first run: when it hasn't been seen and there's no progress at all (no lines, no
    // stars), once the launch king has played (about 1.25s; skipped with Reduce Motion). Not when
    // the launch already went somewhere (a Spotlight result or a reminder tap), and not for a
    // signed-in learner (a reinstall keeps the session in the Keychain; their progress is on its
    // way).
    private func checkWelcome() async {
        guard !Self.welcomeChecked else { return }
        Self.welcomeChecked = true
        if !reduceMotion { try? await Task.sleep(for: .milliseconds(1300)) }
        guard !UserDefaults.standard.bool(forKey: Prefs.welcomedKey),
            store.state.lines.isEmpty, store.repertoireSlugs().isEmpty,
            router.tab == .openings, router.openings.path.isEmpty,
            !Self.signedIn
        else { return }
        router.welcomeShown = true
    }
}

extension RootView {
    @MainActor fileprivate static var signedIn: Bool {
        if case .signedIn = Account.shared.status { return true }
        return false
    }
}

// Settings in a sheet with "Done".
private struct SettingsSheet: View {
    var body: some View {
        NavigationStack {
            SettingsView()
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .confirmationAction) {
                        Button("Done") { AppRouter.shared.settingsShown = false }
                            .accessibilityIdentifier("settings-done")
                    }
                }
        }
    }
}

// MARK: - Profile button

// The profile button that opens Settings, for the toolbar of each tab's root screen. Use
// `.profileToolbar()`, or put `ProfileButton()` in a ToolbarItem of your own toolbar.
struct ProfileButton: View {
    var body: some View {
        Button {
            AppRouter.shared.settingsShown = true
        } label: {
            Label("Settings", systemImage: "person.crop.circle")
        }
        .accessibilityLabel("Settings")
        .accessibilityIdentifier("settings-button")
    }
}

extension View {
    // Adds the profile button at the trailing end of the navigation bar.
    func profileToolbar() -> some View {
        toolbar {
            ToolbarItem(placement: .topBarTrailing) { ProfileButton() }
        }
    }
}

// MARK: - Zoom into an opening

// An opening row's mini board zooms into the opening's page. Each tab's stack provides the
// namespace; `arm` records which row was tapped, so only a push from a row zooms (a push from
// Continue, a repertoire slot or Spotlight uses the system push), and only while that opening
// stays on the stack, so the zoom back lands on the same row.
@MainActor @Observable final class ZoomArm {
    var slug: String?
}

struct OpeningZoom {
    let namespace: Namespace.ID
    let arm: ZoomArm
}

private struct OpeningZoomKey: EnvironmentKey {
    static let defaultValue: OpeningZoom? = nil
}

extension EnvironmentValues {
    var openingZoom: OpeningZoom? {
        get { self[OpeningZoomKey.self] }
        set { self[OpeningZoomKey.self] = newValue }
    }
}

extension View {
    // The row side: mark this view (the row's mini board) as the zoom's source.
    @ViewBuilder func openingZoomSource(_ slug: String, _ zoom: OpeningZoom?) -> some View {
        if let zoom {
            matchedTransitionSource(id: slug, in: zoom.namespace)
        } else {
            self
        }
    }
}

// The page side: zoom in from the row when the row was the one tapped; the system push with
// Reduce Motion or from anywhere else. Decided once, when the page first appears, so disarming
// as the page pops doesn't change its transition mid-flight.
private struct OpeningZoomDestination: ViewModifier {
    let slug: String
    @Environment(\.openingZoom) private var zoom
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var decided: Bool?

    func body(content: Content) -> some View {
        let zoomed = decided ?? (zoom?.arm.slug == slug && !reduceMotion)
        Group {
            if zoomed, let zoom {
                content.navigationTransition(.zoom(sourceID: slug, in: zoom.namespace))
            } else {
                content
            }
        }
        .onAppear { if decided == nil { decided = zoomed } }
    }
}

// One tab's NavigationStack, bound to its Navigator, which screens find in the environment.
private struct TabStack<Root: View>: View {
    @Bindable var nav: Navigator
    @ViewBuilder let root: () -> Root
    @Namespace private var zoomSpace
    @State private var arm = ZoomArm()

    var body: some View {
        NavigationStack(path: $nav.path) {
            root().navigationDestination(for: Route.self) { RouteView(route: $0) }
        }
        .environment(nav)
        .environment(\.openingZoom, OpeningZoom(namespace: zoomSpace, arm: arm))
        // Disarm once the zoomed opening leaves the stack.
        .onChange(of: nav.path) { _, path in
            if let slug = arm.slug, !path.contains(.opening(slug)) { arm.slug = nil }
        }
    }
}

// The screen for each route.
struct RouteView: View {
    let route: Route

    var body: some View {
        switch route {
        case .opening(let slug):
            if let o = ContentStore.shared.opening(slug) {
                OpeningDetailView(opening: o).modifier(OpeningZoomDestination(slug: slug))
            }
        case .learn(let key):
            if let (o, l) = ContentStore.shared.line(forKey: key) {
                LearnView(opening: o, line: l)
            }
        case .drill(let key):
            if let (o, l) = ContentStore.shared.line(forKey: key) {
                DrillScreen(opening: o, line: l)
            }
        case .practice(let key, let ply):
            if let (o, l) = ContentStore.shared.line(forKey: key) {
                DrillScreen(opening: o, line: l, practicePly: ply)
            }
        case .reviewSession(let keys):
            ReviewSessionView(queue: keys)
        case .repertoireDrill:
            RepertoireDrillView()
        case .chessComGame(let id):
            // Its own state for each game: "Older game" replaces one with another in place.
            GameReplayView(id: id).id(id)
        }
    }
}
