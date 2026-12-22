// The tab bar: Openings, Review (badged with the due count) and Settings, each its own
// NavigationStack. iOS 26 draws the tab bar in Liquid Glass.
import SwiftUI

struct RootView: View {
    @Bindable private var router = AppRouter.shared
    private let store = ProgressStore.shared
    private let clock = Clock.shared
    @Environment(\.scenePhase) private var scenePhase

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
            Tab("Settings", systemImage: "gearshape", value: AppTab.settings) {
                NavigationStack { SettingsView() }
            }
        }
        .task { await clock.run() }
        .onChange(of: scenePhase) { _, phase in if phase == .active { clock.refresh() } }
        // "Review done" is for the review just finished: leaving the tab clears it.
        .onChange(of: router.tab) { old, _ in
            if old == .review { router.reviewFinished = false }
        }
    }
}

// One tab's NavigationStack, bound to its Navigator, which screens find in the environment.
private struct TabStack<Root: View>: View {
    @Bindable var nav: Navigator
    @ViewBuilder let root: () -> Root

    var body: some View {
        NavigationStack(path: $nav.path) {
            root().navigationDestination(for: Route.self) { RouteView(route: $0) }
        }
        .environment(nav)
    }
}

// The screen for each route.
struct RouteView: View {
    let route: Route

    var body: some View {
        switch route {
        case .opening(let slug):
            if let o = ContentStore.shared.opening(slug) { OpeningDetailView(opening: o) }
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
        }
    }
}
