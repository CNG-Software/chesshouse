// Where the app is: the selected tab, and each tab's navigation path. Anyone may set `tab`
// (a reminder tap opens Review); screens push and pop through their tab's Navigator.
import Observation
import SwiftUI

enum AppTab: Hashable { case openings, review, settings }

// A screen in a tab's NavigationStack. Lines are named by their progress key ("slug/line").
enum Route: Hashable {
    case opening(String)  // slug
    case learn(String)  // line key
    case drill(String)  // line key
    case practice(String, ply: Int)  // a trouble spot: line key and index into line.steps
    case reviewSession([String])  // the due queue, frozen when the review starts
}

@MainActor @Observable final class Navigator {
    var path: [Route] = []

    func push(_ route: Route) { path.append(route) }
    func pop() { if !path.isEmpty { path.removeLast() } }
    func popToRoot() { path.removeAll() }

    // "Back to the Italian Game": unwind to that opening's page if it's on the stack,
    // otherwise show it in place of what's there.
    func backToOpening(_ slug: String) {
        if let i = path.lastIndex(of: .opening(slug)) {
            path = Array(path.prefix(i + 1))
        } else {
            path = [.opening(slug)]
        }
    }
}

@MainActor @Observable final class AppRouter {
    static let shared = AppRouter()
    var tab: AppTab = .openings
    let openings = Navigator()
    let review = Navigator()
    // Set when a review session finishes, so Review shows "Review done" until the queue
    // fills again (the web keeps this in the page's state).
    var reviewFinished = false
}
