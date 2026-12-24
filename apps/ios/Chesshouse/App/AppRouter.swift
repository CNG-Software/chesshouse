// Where the app is: the selected tab, and each tab's navigation path. Anyone may set `tab`
// (a reminder tap opens Review); screens push and pop through their tab's Navigator.
import Observation
import SwiftUI

// Settings isn't a tab: it opens as a sheet from the profile button (`settingsShown`).
enum AppTab: Hashable { case openings, review, progress, search }

// A screen in a tab's NavigationStack. Lines are named by their progress key ("slug/line").
enum Route: Hashable {
    case opening(String)  // slug
    case learn(String)  // line key
    case drill(String)  // line key
    case practice(String, ply: Int)  // a trouble spot: line key and index into line.steps
    case reviewSession([String])  // the due queue, frozen when the review starts
    case repertoireDrill  // rounds over the starred openings' lines
    case yourGames  // "Your games": the learner's Chess.com games against our lines
    case chessComGame(String)  // one of those games on the board, by its id (the game URL)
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
    let progress = Navigator()
    let search = Navigator()
    // The Settings sheet, from the profile button on each tab's root screen (or the first run's
    // "I have an account").
    var settingsShown = false
    // The first run (WelcomeView), as a full-screen cover. RootView decides at launch.
    var welcomeShown = false

    // Spotlight and other links into the app: show an opening, or a line's Learn, on Openings.
    func openOpening(_ slug: String) {
        settingsShown = false
        tab = .openings
        openings.path = [.opening(slug)]
    }

    // "Review N lines" and the like: Review from its start, not wherever it was left.
    func showReview() {
        review.popToRoot()
        tab = .review
    }

    // A reminder tap: Review, in front of any sheet or the first run. A review already under
    // way stays where it was.
    func openReview() {
        settingsShown = false
        welcomeShown = false
        tab = .review
    }

    func openLine(_ key: String) {
        settingsShown = false
        tab = .openings
        let slug = String(key.split(separator: "/", maxSplits: 1).first ?? "")
        openings.path = [.opening(slug), .learn(key)]
    }
    // Set when a review session finishes, so Review shows "Review done" until the queue
    // fills again (the web keeps this in the page's state).
    var reviewFinished = false
}
